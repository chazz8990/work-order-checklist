// Work order checklist. Classic script: config.js and logic.js load first.
(function () {
  "use strict";

  const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
  const Logic = window.ChecklistLogic;

  const state = {
    api: null,
    session: null,
    tickets: [],
    error: "",
    status: "",
    loading: false,
    saving: false,
    editing: false
  };

  const inflight = new Map();
  let dataGeneration = 0;
  let refreshSeq = 0;
  let started = false;

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    const options = attrs || {};
    const kids = children || [];
    for (const [key, value] of Object.entries(options)) {
      if (key === "checked") {
        node.checked = Boolean(value);
        continue;
      }
      if (value == null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key === "checked") node.checked = Boolean(value);
      else if (key === "value") {
        node.setAttribute("value", String(value));
        node.value = String(value);
      } else if (typeof value === "function" && key.startsWith("on")) {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, String(value));
    }
    for (const child of kids) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function mount(node) {
    document.getElementById("app").replaceChildren(node);
  }

  function currentRoute() {
    const raw = location.hash.replace(/^#/, "");
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch (error) {
      id = raw;
    }
    if (!id) return { name: "history" };
    if (id === "new") return { name: "new" };
    return { name: "ticket", id };
  }

  function setError(text) {
    state.error = text || "";
    const node = document.querySelector("[data-error]");
    if (node) node.textContent = state.error;
  }

  function setStatus(text) {
    state.status = text || "";
    const node = document.querySelector("[data-status]");
    if (node) node.textContent = state.status;
  }

  function noteLocalEdit() {
    dataGeneration += 1;
  }

  function overlayInflight(tickets) {
    const overrides = new Map();
    for (const ticket of state.tickets) {
      for (const job of ticket.jobs) {
        if (inflight.has(job.id)) overrides.set(job.id, job.checked);
      }
    }
    for (const ticket of tickets) {
      for (const job of ticket.jobs) {
        if (overrides.has(job.id)) job.checked = overrides.get(job.id);
      }
    }
    return tickets;
  }

  function asError(error) {
    if (!error) return new Error("Request failed.");
    if (error.code === "23505") {
      return new Error("A ticket for this date and vehicle already exists.");
    }
    const message = error.message || "Request failed.";
    if (/invalid login credentials/i.test(message)) {
      return new Error("Email or password is incorrect.");
    }
    return new Error(message);
  }

  function normalizeTicket(row) {
    const date = String(row.ticket_date || "").slice(0, 10);
    if (!Logic.parseCivilDate(date)) throw new Error("A ticket has a bad date.");
    const jobs = (row.ticket_jobs || []).map((job) => ({
      id: job.id,
      name: job.name,
      tenths: Logic.toTenths(job.hours),
      checked: Boolean(job.checked),
      position: Number(job.position)
    })).sort((a, b) => a.position - b.position);
    return {
      id: row.id,
      date,
      vehicle: row.vehicle,
      jobs
    };
  }

  function createSupabaseApi(client) {
    return {
      onAuthChange(callback) {
        const { data } = client.auth.onAuthStateChange((_event, session) => {
          callback(session);
        });
        return () => data.subscription.unsubscribe();
      },
      async signIn(email, password) {
        const { error } = await client.auth.signInWithPassword({
          email: String(email).trim(),
          password: String(password)
        });
        if (error) throw asError(error);
      },
      async signOut() {
        const { error } = await client.auth.signOut();
        if (error) throw asError(error);
      },
      async listTickets() {
        const { data, error } = await client
          .from("tickets")
          .select("id, ticket_date, vehicle, ticket_jobs (id, position, name, hours, checked)")
          .order("ticket_date", { ascending: false });
        if (error) throw asError(error);
        return (data || []).map(normalizeTicket);
      },
      async setJobChecked(jobId, checked) {
        const { data, error } = await client
          .from("ticket_jobs")
          .update({ checked: Boolean(checked) })
          .eq("id", jobId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not save the check.");
      },
      async setAllChecked(ticketId, checked) {
        const { error } = await client
          .from("ticket_jobs")
          .update({ checked: Boolean(checked) })
          .eq("ticket_id", ticketId);
        if (error) throw asError(error);
      },
      async createTicket(input) {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) throw asError(sessionError);
        const userId = sessionData.session && sessionData.session.user && sessionData.session.user.id;
        if (!userId) throw new Error("Sign in required.");

        const { error: ticketError } = await client.from("tickets").insert({
          id: input.id,
          user_id: userId,
          ticket_date: input.date,
          vehicle: input.vehicle
        });
        if (ticketError) throw asError(ticketError);

        const rows = input.jobs.map((job, position) => ({
          ticket_id: input.id,
          user_id: userId,
          position,
          name: job.name,
          hours: Logic.formatHours(job.tenths),
          checked: false
        }));

        const { data: jobRows, error: jobError } = await client
          .from("ticket_jobs")
          .insert(rows)
          .select("id, position, name, hours, checked");

        if (jobError || !jobRows || jobRows.length !== rows.length) {
          await client.from("tickets").delete().eq("id", input.id);
          throw jobError ? asError(jobError) : new Error("Could not save the jobs.");
        }

        return normalizeTicket({
          id: input.id,
          ticket_date: input.date,
          vehicle: input.vehicle,
          ticket_jobs: jobRows
        });
      },
      subscribe(onChange) {
        let timer = null;
        const ping = () => {
          clearTimeout(timer);
          timer = setTimeout(onChange, 250);
        };
        const channel = client
          .channel("work-order-checklist")
          .on("postgres_changes", { event: "*", schema: "public", table: "tickets" }, ping)
          .on("postgres_changes", { event: "*", schema: "public", table: "ticket_jobs" }, ping)
          .subscribe();
        return () => {
          clearTimeout(timer);
          client.removeChannel(channel);
        };
      }
    };
  }

  function shell(content, options) {
    const signedIn = Boolean(state.session);
    const route = currentRoute();
    const actions = [];
    if (signedIn && route.name !== "new") {
      actions.push(el("a", { href: "#new", class: "top-link", text: "Add ticket" }));
    }
    if (signedIn) {
      actions.push(el("button", {
        type: "button",
        class: "top-button",
        text: "Sign out",
        onclick: onSignOut
      }));
    }
    const parts = Array.isArray(content) ? content : [content];
    const narrow = options && options.narrow;
    return el("div", { class: "page" }, [
      el("header", { class: "topbar" }, [
        el("a", { class: "brand", href: "#", text: "Work orders" }),
        el("div", { class: "top-actions" }, actions)
      ]),
      el("main", { class: narrow ? "wrap wrap-narrow" : "wrap" }, [
        el("p", { class: "banner", role: "alert", "data-error": "true", text: state.error || "" }),
        el("p", { class: "status", role: "status", "data-status": "true", text: state.status || "" }),
        ...parts
      ])
    ]);
  }

  function renderStaticMessage(title, message) {
    document.title = title + " · Work orders";
    mount(el("div", { class: "page" }, [
      el("header", { class: "topbar" }, [
        el("span", { class: "brand", text: "Work orders" })
      ]),
      el("main", { class: "wrap wrap-narrow" }, [
        el("section", { class: "card" }, [
          el("h1", { text: title }),
          el("p", { text: message })
        ])
      ])
    ]));
  }

  function notConfiguredMessage(problem) {
    if (problem === "service_role") {
      return "config.js has a service_role key. Put the anon public key in SUPABASE_ANON_KEY instead, then reload.";
    }
    if (problem === "url") {
      return "SUPABASE_URL in config.js needs to be the https project URL. A local project can use http://127.0.0.1 or http://localhost.";
    }
    return "This checklist is not configured yet. Open config.js and set SUPABASE_URL and SUPABASE_ANON_KEY. The README has the setup steps.";
  }

  function drawSignIn() {
    document.title = "Sign in · Work orders";
    const email = el("input", {
      id: "sign-in-email",
      type: "email",
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: "false",
      required: true,
      maxlength: "200"
    });
    const password = el("input", {
      id: "sign-in-password",
      type: "password",
      autocomplete: "current-password",
      required: true,
      maxlength: "200"
    });
    const submit = el("button", { class: "button-primary", type: "submit", text: "Sign in" });
    const form = el("form", { id: "sign-in-form", class: "card" }, [
      el("h1", { text: "Sign in" }),
      el("p", { class: "lede", text: "Use the account set up for this checklist." }),
      el("label", { class: "field" }, [el("span", { text: "Email" }), email]),
      el("label", { class: "field" }, [el("span", { text: "Password" }), password]),
      submit
    ]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.saving) return;
      state.saving = true;
      submit.disabled = true;
      setError("");
      setStatus("");
      try {
        await state.api.signIn(email.value, password.value);
        state.saving = false;
      } catch (error) {
        state.saving = false;
        submit.disabled = false;
        setError(error.message || "Could not sign in.");
      }
    });
    return shell(form, { narrow: true });
  }

  function drawHistory() {
    document.title = "Work orders";
    const weeks = Logic.groupByPayWeek(state.tickets);
    const blocks = [
      el("div", { class: "page-head" }, [
        el("h1", { text: "Tickets" }),
        el("p", {
          class: "lede",
          text: "Newest week first. Weeks are labeled Monday–Saturday. A ticket dated Sunday counts in the week that starts that Sunday."
        })
      ])
    ];
    if (weeks.length === 0) {
      blocks.push(el("p", { text: "No tickets yet." }));
      blocks.push(el("a", { class: "button-primary", href: "#new", text: "Add ticket" }));
      return shell(blocks);
    }
    for (const week of weeks) {
      const section = el("section", { class: "week" }, [
        el("header", { class: "week-head" }, [
          el("h2", { text: week.label }),
          el("p", { class: "week-total", text: "Week " + Logic.formatHours(week.totalTenths) + " hrs" })
        ])
      ]);
      for (const day of week.days) {
        section.append(el("div", { class: "day-head" }, [
          el("h3", { text: day.label }),
          el("p", { class: "day-total", text: "Day " + Logic.formatHours(day.totalTenths) + " hrs" })
        ]));
        for (const ticket of day.tickets) {
          section.append(el("a", {
            class: "ticket-link",
            href: "#" + ticket.id,
            "data-ticket-id": ticket.id
          }, [
            el("span", { class: "vehicle", text: ticket.vehicle }),
            el("span", {
              class: "meta",
              text: Logic.formatShortDate(ticket.date) + " · " + Logic.progressLabel(ticket)
            }),
            el("span", { class: "hrs", text: Logic.formatHours(Logic.ticketTenths(ticket)) + " hrs" })
          ]));
        }
      }
      blocks.push(section);
    }
    return shell(blocks);
  }

  function paintTotals(ticket) {
    const total = Logic.ticketTenths(ticket);
    const done = Logic.doneTenths(ticket);
    const left = total - done;
    const doneNode = document.querySelector("[data-done]");
    const leftNode = document.querySelector("[data-left]");
    const totalNode = document.querySelector("[data-total]");
    const progress = document.querySelector("[data-progress]");
    if (doneNode) doneNode.textContent = Logic.formatHours(done) + " hrs";
    if (leftNode) leftNode.textContent = Logic.formatHours(left) + " hrs";
    if (totalNode) totalNode.textContent = Logic.formatHours(total) + " hrs";
    if (progress) progress.textContent = Logic.progressLabel(ticket);
  }

  function paintTicket(ticket) {
    for (const job of ticket.jobs) {
      const row = document.querySelector('[data-job-id="' + CSS.escape(job.id) + '"]');
      if (!row) continue;
      row.classList.toggle("is-checked", job.checked);
      const box = row.querySelector("input");
      if (box) box.checked = job.checked;
    }
    paintTotals(ticket);
  }

  async function saveCheck(ticket, job, next, row) {
    const seq = (inflight.get(job.id) || 0) + 1;
    inflight.set(job.id, seq);
    noteLocalEdit();
    job.checked = next;
    row.classList.toggle("is-checked", next);
    paintTotals(ticket);
    setStatus("Saving…");
    try {
      await state.api.setJobChecked(job.id, next);
      if (inflight.get(job.id) !== seq) return;
      setStatus("Saved");
      setError("");
    } catch (error) {
      if (inflight.get(job.id) !== seq) return;
      job.checked = !next;
      paintTicket(ticket);
      setStatus("");
      setError(error.message || "Could not save the check.");
    } finally {
      if (inflight.get(job.id) === seq) inflight.delete(job.id);
    }
  }

  async function uncheckAll(ticket) {
    if (state.saving) return;
    if (ticket.jobs.every((job) => !job.checked)) return;
    const previous = ticket.jobs.map((job) => job.checked);
    state.saving = true;
    noteLocalEdit();
    for (const job of ticket.jobs) job.checked = false;
    paintTicket(ticket);
    setStatus("Saving…");
    try {
      await state.api.setAllChecked(ticket.id, false);
      setStatus("Saved");
      setError("");
    } catch (error) {
      ticket.jobs.forEach((job, index) => {
        job.checked = previous[index];
      });
      paintTicket(ticket);
      setStatus("");
      setError(error.message || "Could not save the checks.");
    } finally {
      state.saving = false;
    }
  }

  async function copyLink(id) {
    const url = new URL(location.href);
    url.search = "";
    url.hash = id;
    try {
      await navigator.clipboard.writeText(url.toString());
      setStatus("Link copied");
    } catch (error) {
      setStatus(url.toString());
    }
  }

  function drawTicket(id) {
    const ticket = state.tickets.find((item) => item.id === id);
    if (!ticket) {
      document.title = "Ticket not found · Work orders";
      return shell([
        el("h1", { text: "Ticket not found" }),
        el("p", { text: "No ticket matches this link." }),
        el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })])
      ]);
    }
    document.title = ticket.vehicle + " · Work orders";
    const total = Logic.ticketTenths(ticket);
    const done = Logic.doneTenths(ticket);
    const rows = ticket.jobs.map((job) => {
      const box = el("input", { type: "checkbox", checked: job.checked });
      const row = el("label", {
        class: job.checked ? "job is-checked" : "job",
        "data-job-id": job.id
      }, [
        box,
        el("span", { class: "job-name", text: job.name }),
        el("span", { class: "job-hours", text: Logic.formatHours(job.tenths) + " hrs" })
      ]);
      box.addEventListener("change", () => {
        if (box.checked === job.checked) return;
        saveCheck(ticket, job, box.checked, row);
      });
      return row;
    });
    return shell([
      el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })]),
      el("h1", { class: "vehicle-title", text: ticket.vehicle }),
      el("p", { class: "ticket-date", text: Logic.formatLongDate(ticket.date) }),
      el("p", { class: "progress", "data-progress": "true", text: Logic.progressLabel(ticket) }),
      el("p", { class: "ticket-id", text: "#" + ticket.id }),
      ...rows,
      el("div", { class: "ticket-actions" }, [
        el("button", {
          type: "button",
          class: "button-small",
          text: "Uncheck all",
          onclick: () => uncheckAll(ticket)
        }),
        el("button", {
          type: "button",
          class: "button-small",
          text: "Copy link",
          onclick: () => copyLink(ticket.id)
        })
      ]),
      el("div", { class: "totals" }, [
        el("span", {}, ["Done ", el("strong", { "data-done": "true", text: Logic.formatHours(done) + " hrs" })]),
        el("span", {}, ["Left ", el("strong", { "data-left": "true", text: Logic.formatHours(total - done) + " hrs" })]),
        el("span", { class: "total-main" }, [
          "Total ",
          el("strong", { "data-total": "true", text: Logic.formatHours(total) + " hrs" })
        ])
      ])
    ]);
  }

  function hoursInputValue(value) {
    return String(value || "").trim().replace(",", ".");
  }

  function drawForm() {
    document.title = "Add ticket · Work orders";
    const vehicleInput = el("input", {
      id: "vehicle",
      type: "text",
      maxlength: "120",
      required: true,
      autocomplete: "off",
      spellcheck: "false",
      placeholder: "Year make model"
    });
    const dateInput = el("input", {
      id: "ticket-date",
      type: "date",
      required: true,
      value: Logic.chicagoDate(new Date())
    });
    const list = el("div", { class: "job-list" });
    const totalLine = el("p", { class: "form-total", text: "Total 0.0 hrs" });
    const submit = el("button", { class: "button-primary", type: "submit", text: "Save ticket" });

    function updateLive() {
      const rows = [...list.querySelectorAll(".edit-job")];
      let sum = 0;
      let invalid = false;
      for (const row of rows) {
        const raw = hoursInputValue(row.querySelector(".job-hours-input").value);
        if (!raw) continue;
        try {
          sum += Logic.toTenths(raw);
        } catch (error) {
          invalid = true;
        }
      }
      totalLine.textContent = invalid ? "Check the hours" : "Total " + Logic.formatHours(sum) + " hrs";
    }

    function bindRow(row) {
      row.querySelector(".remove-job").addEventListener("click", () => {
        if (list.querySelectorAll(".edit-job").length === 1) {
          row.querySelector(".job-name-input").value = "";
          row.querySelector(".job-hours-input").value = "";
        } else {
          row.remove();
        }
        updateLive();
      });
      row.querySelector(".job-hours-input").addEventListener("input", updateLive);
    }

    function addRow() {
      const row = el("div", { class: "edit-job" }, [
        el("input", {
          class: "job-name-input",
          type: "text",
          maxlength: "160",
          placeholder: "Job name",
          autocomplete: "off",
          spellcheck: "false",
          "aria-label": "Job name"
        }),
        el("input", {
          class: "job-hours-input",
          type: "text",
          inputmode: "decimal",
          placeholder: "0.0",
          "aria-label": "Hours"
        }),
        el("button", { type: "button", class: "button-small remove-job", text: "Remove" })
      ]);
      bindRow(row);
      list.append(row);
      return row;
    }

    addRow();
    addRow();
    addRow();

    const form = el("form", { id: "ticket-form", class: "card" }, [
      el("h1", { text: "Add ticket" }),
      el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })]),
      el("label", { class: "field" }, [el("span", { text: "Vehicle" }), vehicleInput]),
      el("label", { class: "field" }, [el("span", { text: "Date" }), dateInput]),
      el("fieldset", { class: "jobs-editor" }, [
        el("legend", { text: "Jobs" }),
        list,
        el("button", {
          type: "button",
          class: "button-small",
          text: "Add job",
          onclick: () => {
            const row = addRow();
            row.querySelector(".job-name-input").focus();
          }
        })
      ]),
      totalLine,
      submit
    ]);

    form.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.tagName === "INPUT") event.preventDefault();
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.saving) return;
      setError("");
      const vehicle = Logic.cleanText(vehicleInput.value);
      const date = dateInput.value;
      if (!vehicle) {
        setError("Enter a vehicle.");
        return;
      }
      if (!Logic.parseCivilDate(date)) {
        setError("Enter a valid date.");
        return;
      }
      const jobs = [];
      for (const row of list.querySelectorAll(".edit-job")) {
        const name = Logic.cleanText(row.querySelector(".job-name-input").value);
        const raw = hoursInputValue(row.querySelector(".job-hours-input").value);
        if (!name && !raw) continue;
        if (!name) {
          setError("Each job needs a name.");
          return;
        }
        if (!raw) {
          setError("Each job needs hours.");
          return;
        }
        let tenths;
        try {
          tenths = Logic.toTenths(raw);
        } catch (error) {
          setError("Hours must be a number like 0.7.");
          return;
        }
        if (tenths < 0 || tenths > 999) {
          setError("Hours must be between 0 and 99.9.");
          return;
        }
        jobs.push({ name, tenths });
      }
      if (jobs.length === 0) {
        setError("Add at least one job.");
        return;
      }
      if (jobs.length > 50) {
        setError("A ticket can have at most 50 jobs.");
        return;
      }
      let id;
      try {
        id = Logic.ticketId(date, vehicle);
      } catch (error) {
        setError(error.message);
        return;
      }
      if (state.tickets.some((ticket) => ticket.id === id)) {
        setError("A ticket for this date and vehicle already exists.");
        return;
      }
      state.saving = true;
      submit.disabled = true;
      setStatus("Saving…");
      try {
        const created = await state.api.createTicket({ id, date, vehicle, jobs });
        noteLocalEdit();
        state.tickets = [created, ...state.tickets.filter((ticket) => ticket.id !== created.id)];
        state.saving = false;
        state.editing = false;
        setStatus("Saved");
        const route = currentRoute();
        if (route.name === "ticket" && route.id === id) render({ resetScroll: true });
        else location.hash = id;
      } catch (error) {
        state.saving = false;
        submit.disabled = false;
        setStatus("");
        setError(error.message || "Could not save the ticket.");
      }
    });

    return shell([
      form
    ]);
  }

  function viewFor(route) {
    if (!state.session) return drawSignIn();
    if (state.loading && state.tickets.length === 0 && route.name !== "new") return drawLoading();
    if (route.name === "new") return drawForm();
    if (route.name === "ticket") return drawTicket(route.id);
    return drawHistory();
  }

  function drawLoading() {
    document.title = "Work orders";
    return shell(el("p", { class: "loading", text: "Loading tickets…" }));
  }

  function render(options) {
    const route = currentRoute();
    state.editing = Boolean(state.session) && route.name === "new";
    if (state.editing && document.getElementById("ticket-form")) {
      const banner = document.querySelector("[data-error]");
      if (banner) banner.textContent = state.error || "";
      const status = document.querySelector("[data-status]");
      if (status) status.textContent = state.status || "";
      return;
    }
    const resetScroll = Boolean(options && options.resetScroll);
    const y = resetScroll ? 0 : window.scrollY;
    mount(viewFor(route));
    window.scrollTo(0, y);
  }

  async function refresh() {
    if (!state.session) return;
    const genAtStart = dataGeneration;
    const seq = ++refreshSeq;
    const firstLoad = state.tickets.length === 0;
    if (firstLoad) {
      state.loading = true;
      state.error = "";
      render();
    }
    try {
      const tickets = await state.api.listTickets();
      if (seq !== refreshSeq || genAtStart !== dataGeneration || !state.session) return;
      state.tickets = overlayInflight(tickets);
      state.error = "";
      state.loading = false;
      render();
    } catch (error) {
      if (seq !== refreshSeq || !state.session) return;
      state.loading = false;
      state.error = "Could not load tickets. " + (error.message || "Try again.");
      render();
    }
  }

  function onHashChange() {
    const route = currentRoute();
    state.editing = route.name === "new";
    state.status = "";
    state.error = "";
    if (route.name === "ticket" && state.session && !state.tickets.some((ticket) => ticket.id === route.id)) {
      state.loading = true;
    }
    render({ resetScroll: true });
    if (state.session && route.name !== "new") refresh();
  }

  function onVisible() {
    if (document.visibilityState !== "visible") return;
    if (!state.session || state.editing) return;
    refresh();
  }

  async function onSignOut() {
    try {
      await state.api.signOut();
    } catch (error) {
      setError(error.message || "Could not sign out.");
    }
  }

  function start(api) {
    if (started) return;
    if (!Logic) {
      renderStaticMessage("Checklist", "The page scripts did not load.");
      return;
    }
    started = true;
    state.api = api;
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("visibilitychange", onVisible);
    if (typeof api.subscribe === "function") {
      api.subscribe(() => {
        if (!state.session || state.editing) return;
        refresh();
      });
    }
    api.onAuthChange((session) => {
      const previous = state.session && state.session.user ? state.session.user.id : null;
      const next = session && session.user ? session.user.id : null;
      state.session = session || null;
      if (!next) {
        state.tickets = [];
        state.loading = false;
        state.editing = false;
        render({ resetScroll: true });
        return;
      }
      // Defer the read so it does not run inside the auth callback lock.
      if (previous !== next || state.tickets.length === 0) {
        if (state.tickets.length === 0) state.loading = true;
        render();
        setTimeout(() => {
          if (!state.session || !state.session.user || state.session.user.id !== next) return;
          refresh();
        }, 0);
      }
    });
  }

  function boot() {
    if (!Logic) {
      renderStaticMessage("Checklist", "The page scripts did not load.");
      return;
    }
    const problem = Logic.configProblem(window.WORK_ORDER_CONFIG);
    if (problem) {
      renderStaticMessage("Not configured", notConfiguredMessage(problem));
      return;
    }
    const cfg = window.WORK_ORDER_CONFIG;
    const url = String(cfg.SUPABASE_URL).trim().replace(/\/$/, "");
    const key = String(cfg.SUPABASE_ANON_KEY).trim();
    import(SUPABASE_CDN).then((mod) => {
      if (typeof mod.createClient !== "function") {
        renderStaticMessage(
          "Sign-in library",
          "The sign-in library did not load. Allow this page to reach cdn.jsdelivr.net and reload."
        );
        return;
      }
      const client = mod.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: "work-order-checklist-auth"
        }
      });
      start(createSupabaseApi(client));
    }).catch(() => {
      renderStaticMessage(
        "Sign-in library",
        "The sign-in library did not load. Allow this page to reach cdn.jsdelivr.net and reload."
      );
    });
  }

  window.WorkOrderApp = { start };
  // A local preview sets WORK_ORDER_MANUAL_START and passes its own client.
  if (!window.WORK_ORDER_MANUAL_START) boot();
})();
