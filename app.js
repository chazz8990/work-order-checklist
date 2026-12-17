// Work order checklist. Classic script: config.js and logic.js load first.
(function () {
  "use strict";

  const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
  const TESSERACT_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.esm.min.js";
  const Logic = window.ChecklistLogic;

  const state = {
    api: null,
    session: null,
    tickets: [],
    invites: [],
    error: "",
    status: "",
    notice: "",
    photoChoice: false,
    addChoice: false,
    addAnother: false,
    nameRules: [],
    loading: false,
    saving: false,
    editing: false,
    passwordSetup: false,
    inviteCode: "",
    inviteStatus: "",
    authChoice: "",
    photoReview: null,
    reviewFresh: false
  };

  const inflight = new Map();
  const uncertainMarks = { vehicles: new Set(), hours: new Set(), checks: new Set() };
  const scanSources = new Map();
  let photoInput = null;
  let cameraInput = null;
  let pageShots = [];
  let pageTicket = null;
  let pageBatch = false;
  let dataGeneration = 0;
  let refreshSeq = 0;
  let started = false;
  let dragSession = null;
  let reorderDepth = 0;
  // Home tracker: Daily -> Weekly -> Countdown -> Daily. Always starts on Daily.
  const GOAL_VIEWS = ["daily", "weekly", "countdown"];
  let goalView = "daily";

  document.addEventListener("touchmove", (event) => {
    if (!dragSession) return;
    if (event.cancelable) event.preventDefault();
  }, { passive: false });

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

  function isAuthHash(hash) {
    return hash.indexOf("=") !== -1 && (
      hash.indexOf("access_token=") !== -1 ||
      hash.indexOf("error=") !== -1 ||
      hash.indexOf("error_description=") !== -1 ||
      hash.indexOf("token_hash=") !== -1
    );
  }

  function clearInviteFromUrl() {
    const url = new URL(location.href);
    if (!url.searchParams.has("invite")) return;
    url.searchParams.delete("invite");
    const next = url.pathname + url.search + url.hash;
    if (next !== location.pathname + location.search + location.hash) {
      history.replaceState(null, "", next);
    }
  }

  function clearAuthFromUrl() {
    const url = new URL(location.href);
    const hash = url.hash.replace(/^#/, "");
    if (isAuthHash(hash)) url.hash = "";
    url.searchParams.delete("code");
    url.searchParams.delete("token_hash");
    const type = url.searchParams.get("type");
    if (type === "recovery" || type === "invite" || type === "signup" || type === "email") {
      url.searchParams.delete("type");
    }
    const next = url.pathname + url.search + url.hash;
    if (next !== location.pathname + location.search + location.hash) {
      history.replaceState(null, "", next);
    }
  }

  function currentRoute() {
    const raw = location.hash.replace(/^#/, "");
    let id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch (error) {
      id = raw;
    }
    if (!id || isAuthHash(id)) return { name: "history" };
    if (id === "new") return { name: "new" };
    if (id === "invites") return { name: "invites" };
    if (id === "daily" || id.indexOf("daily/") === 0) {
      const parts = id.split("/");
      return { name: "daily", sunday: parts[1] || "", day: parts[2] || "" };
    }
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
      ticket.vehicleUncertain = Boolean(ticket.vehicleUncertain) || uncertainMarks.vehicles.has(ticket.id);
      ticket.checkHours = Boolean(ticket.checkHours) || uncertainMarks.checks.has(ticket.id);
      for (const job of ticket.jobs) {
        if (overrides.has(job.id)) job.checked = overrides.get(job.id);
        job.uncertainHours = Boolean(job.uncertainHours) || uncertainMarks.hours.has(job.id) || readFlags(ticket.id).jobs.indexOf(job.id) >= 0;
        const source = scanSources.get(job.id);
        if (source) {
          job.sourceHeader = source.header;
          job.sourceArticle = source.article;
          job.sourceTenths = source.sourceTenths;
        }
      }
    }
    return tickets;
  }

  function rememberScan(job) {
    if (!job || !job.id) return;
    if (!job.sourceHeader && !job.sourceArticle) return;
    scanSources.set(job.id, {
      header: job.sourceHeader || "",
      article: job.sourceArticle || "",
      sourceTenths: job.sourceTenths
    });
  }

  function scanSource(job) {
    return scanSources.get(job.id) || {
      header: job.sourceHeader || "",
      article: job.sourceArticle || "",
      sourceTenths: job.sourceTenths
    };
  }

  function putNameRule(rule) {
    const next = {
      headerKey: rule.headerKey || "",
      articleNumber: rule.articleNumber || "",
      name: Logic.cleanText(rule.name)
    };
    if (!next.name) return;
    state.nameRules = (state.nameRules || []).filter((item) => {
      if (next.articleNumber) return item.articleNumber !== next.articleNumber;
      return !(item.headerKey === next.headerKey && !item.articleNumber);
    });
    state.nameRules.push(next);
  }

  async function rememberNameRule(rule) {
    putNameRule(rule);
    if (!state.api || typeof state.api.upsertJobNameRule !== "function") return;
    try {
      await state.api.upsertJobNameRule(rule);
    } catch (error) {
      if (!Logic.isMissingRulesTable(error.message)) {
        setError(error.message || "Could not save that name for next time.");
      }
    }
  }

  function asError(error) {
    if (!error) return new Error("Request failed.");
    if (error.code === "23505") {
      return new Error("Could not save that ticket. Open the list if it is already there.");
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
      checkedAt: job.checked_at || null,
      fluids: Logic.cleanFluids(job.fluids),
      position: Number(job.position)
    })).sort((a, b) => a.position - b.position);
    return {
      id: row.id,
      date,
      vehicle: row.vehicle,
      completedAt: row.completed_at || null,
      pausedAt: row.paused_at || null,
      rtiAt: row.rti_at || null,
      createdAt: row.created_at || null,
      jobs
    };
  }

  function createSupabaseApi(client) {
    function clientAuth() {
      return client.auth.getSession();
    }
    async function userIdFromSession() {
      const { data: sessionData, error: sessionError } = await clientAuth();
      if (sessionError) throw asError(sessionError);
      const userId = sessionData.session && sessionData.session.user && sessionData.session.user.id;
      if (!userId) throw new Error("Sign in required.");
      return userId;
    }
    return {
      onAuthChange(callback) {
        const { data } = client.auth.onAuthStateChange((event, session) => {
          callback(event, session);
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
        const order = { ascending: false };
        const withFluids = "id, ticket_date, vehicle, completed_at, paused_at, rti_at, created_at, ticket_jobs (id, position, name, hours, checked, checked_at, fluids)";
        const plain = "id, ticket_date, vehicle, completed_at, paused_at, rti_at, created_at, ticket_jobs (id, position, name, hours, checked, checked_at)";
        let result = await client.from("tickets").select(withFluids).order("ticket_date", order);
        if (result.error && Logic.isMissingFluidsColumn(result.error.message)) {
          result = await client.from("tickets").select(plain).order("ticket_date", order);
        }
        if (result.error) throw asError(result.error);
        return (result.data || []).map(normalizeTicket);
      },
      async setJobChecked(jobId, checked, checkedAt) {
        const { data, error } = await client
          .from("ticket_jobs")
          .update({
            checked: Boolean(checked),
            checked_at: checked ? (checkedAt || new Date().toISOString()) : null
          })
          .eq("id", jobId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not save the check.");
      },
      async patchTicket(ticketId, fields) {
        const patch = {};
        if (Object.prototype.hasOwnProperty.call(fields, "completedAt")) patch.completed_at = fields.completedAt || null;
        if (Object.prototype.hasOwnProperty.call(fields, "pausedAt")) patch.paused_at = fields.pausedAt || null;
        if (Object.prototype.hasOwnProperty.call(fields, "rtiAt")) patch.rti_at = fields.rtiAt || null;
        if (Object.prototype.hasOwnProperty.call(fields, "vehicle")) patch.vehicle = fields.vehicle;
        if (Object.prototype.hasOwnProperty.call(fields, "date")) patch.ticket_date = fields.date;
        const { data, error } = await client
          .from("tickets")
          .update(patch)
          .eq("id", ticketId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not update the ticket.");
      },
      async setTicketCompleted(ticketId, completedAt) {
        const { data, error } = await client
          .from("tickets")
          .update({ completed_at: completedAt || null })
          .eq("id", ticketId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not update the ticket.");
      },
      async setCompletedOn(ticketId, completedAt) {
        const { data, error } = await client
          .from("tickets")
          .update({ completed_at: completedAt })
          .eq("id", ticketId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not update the ticket.");
        const { error: jobError } = await client
          .from("ticket_jobs")
          .update({ checked_at: completedAt })
          .eq("ticket_id", ticketId)
          .eq("checked", true);
        if (jobError) throw asError(jobError);
      },
      async setAllChecked(ticketId, checked) {
        const { error } = await client
          .from("ticket_jobs")
          .update({
            checked: Boolean(checked),
            checked_at: checked ? new Date().toISOString() : null
          })
          .eq("ticket_id", ticketId);
        if (error) throw asError(error);
      },
      async reorderJobs(jobs, orderedIds) {
        const writes = Logic.positionWrites(jobs, orderedIds);
        for (const write of writes) {
          const { error } = await client.from("ticket_jobs").update({ position: write.position }).eq("id", write.id);
          if (error) throw asError(error);
        }
      },
      async updateJob(jobId, fields) {
        const patch = {};
        if (fields.name != null) patch.name = fields.name;
        if (fields.hours != null) patch.hours = fields.hours;
        if (fields.fluids != null) patch.fluids = fields.fluids.length ? fields.fluids : null;
        if (fields.position != null) patch.position = fields.position;
        const { data, error } = await client
          .from("ticket_jobs")
          .update(patch)
          .eq("id", jobId)
          .select("id");
        if (error && Logic.isMissingFluidsColumn(error.message)) {
          throw new Error("Fluids are not available yet.");
        }
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not save the job.");
      },
      async addJob(ticketId, job) {
        const userId = await userIdFromSession();
        const { data, error } = await client
          .from("ticket_jobs")
          .insert({
            ticket_id: ticketId,
            user_id: userId,
            position: job.position,
            name: job.name,
            hours: Logic.formatHours(job.tenths),
            checked: false
          })
          .select("id, position, name, hours, checked");
        if (error) throw asError(error);
        if (!data || !data[0]) throw new Error("Could not add the job.");
        return {
          id: data[0].id,
          name: data[0].name,
          tenths: Logic.toTenths(data[0].hours),
          checked: Boolean(data[0].checked),
          position: Number(data[0].position)
        };
      },
      async listJobNameRules() {
        const { data, error } = await client
          .from("job_name_rules")
          .select("header_key, article_number, name");
        if (error && Logic.isMissingRulesTable(error.message)) return [];
        if (error) throw asError(error);
        return (data || []).map((row) => ({
          headerKey: row.header_key || "",
          articleNumber: row.article_number || "",
          name: row.name
        }));
      },
      async upsertJobNameRule(rule) {
        const userId = await userIdFromSession();
        const headerKey = rule.headerKey || "";
        const articleNumber = rule.articleNumber || null;
        const name = Logic.cleanText(rule.name);
        if (!name) return;
        let lookup = client.from("job_name_rules").select("id").eq("user_id", userId);
        lookup = articleNumber
          ? lookup.eq("article_number", articleNumber)
          : lookup.eq("header_key", headerKey).is("article_number", null);
        const existing = await lookup.limit(1);
        if (existing.error && Logic.isMissingRulesTable(existing.error.message)) return;
        if (existing.error) throw asError(existing.error);
        const found = existing.data && existing.data[0];
        if (found) {
          const { error } = await client
            .from("job_name_rules")
            .update({
              header_key: headerKey,
              name: name,
              updated_at: new Date().toISOString()
            })
            .eq("id", found.id);
          if (error && Logic.isMissingRulesTable(error.message)) return;
          if (error) throw asError(error);
          return;
        }
        const { error } = await client.from("job_name_rules").insert({
          user_id: userId,
          header_key: headerKey,
          article_number: articleNumber,
          name: name
        });
        if (error && Logic.isMissingRulesTable(error.message)) return;
        if (error) throw asError(error);
      },
      async deleteJob(jobId) {
        const { data, error } = await client
          .from("ticket_jobs")
          .delete()
          .eq("id", jobId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not delete the job.");
      },
      async deleteTicket(ticketId) {
        const { error: jobError } = await client
          .from("ticket_jobs")
          .delete()
          .eq("ticket_id", ticketId);
        if (jobError) throw asError(jobError);
        const { data, error } = await client
          .from("tickets")
          .delete()
          .eq("id", ticketId)
          .select("id");
        if (error) throw asError(error);
        if (!data || data.length === 0) throw new Error("Could not delete the ticket.");
      },
      async resetPassword(email) {
        const { error } = await client.auth.resetPasswordForEmail(String(email).trim(), {
          redirectTo: Logic.SITE_URL
        });
        if (error) throw asError(error);
      },
      async updatePassword(password) {
        const { error } = await client.auth.updateUser({ password: String(password) });
        if (error) throw asError(error);
      },
      async signUp(email, password, inviteCode) {
        const { data, error } = await client.auth.signUp({
          email: String(email).trim(),
          password: String(password),
          options: {
            data: { invite_code: inviteCode },
            emailRedirectTo: Logic.SITE_URL
          }
        });
        if (error) throw asError(error);
        return data;
      },
      async listInvites() {
        const { data, error } = await client
          .from("invites")
          .select("code, created_at, used_at, expires_at")
          .order("created_at", { ascending: false });
        if (error) throw asError(error);
        return data || [];
      },
      async createInvite(code) {
        const userId = await userIdFromSession();
        const { error } = await client.from("invites").insert({ code, created_by: userId });
        if (error) throw asError(error);
      },
      async inviteStatus(code) {
        const { data, error } = await client.rpc("invite_status", { invite_code: code });
        if (error) throw asError(error);
        return typeof data === "string" ? data : "";
      },
      async revokeInvite(code) {
        const { error } = await client.from("invites").delete().eq("code", code);
        if (error) throw asError(error);
      },
      async createTicket(input) {
        const userId = await userIdFromSession();

        const { error: ticketError } = await client.from("tickets").insert({
          id: input.id,
          user_id: userId,
          ticket_date: input.date,
          vehicle: input.vehicle,
          completed_at: input.completedAt || null,
          paused_at: null,
          rti_at: input.rtiAt || null
        });
        if (ticketError) throw asError(ticketError);

        if (!input.jobs.length) {
          return normalizeTicket({
            id: input.id,
            ticket_date: input.date,
            vehicle: input.vehicle,
            completed_at: input.completedAt || null,
            paused_at: null,
            rti_at: input.rtiAt || null,
            created_at: new Date().toISOString(),
            ticket_jobs: []
          });
        }

        const rows = input.jobs.map((job, position) => {
          const row = {
            ticket_id: input.id,
            user_id: userId,
            position,
            name: job.name,
            hours: Logic.formatHours(job.tenths),
            checked: Boolean(input.completedAt || input.rtiAt),
            checked_at: input.rtiAt || input.completedAt || null
          };
          const fluids = Logic.cleanFluids(job.fluids);
          if (fluids.length) row.fluids = fluids;
          return row;
        });

        let jobResult = await client
          .from("ticket_jobs")
          .insert(rows)
          .select("id, position, name, hours, checked, checked_at, fluids");
        if (jobResult.error && Logic.isMissingFluidsColumn(jobResult.error.message)) {
          const plainRows = rows.map((row) => {
            const copy = Object.assign({}, row);
            delete copy.fluids;
            return copy;
          });
          jobResult = await client
            .from("ticket_jobs")
            .insert(plainRows)
            .select("id, position, name, hours, checked, checked_at");
        }
        const jobRows = jobResult.data;
        const jobError = jobResult.error;

        if (jobError || !jobRows || jobRows.length !== rows.length) {
          await client.from("tickets").delete().eq("id", input.id);
          throw jobError ? asError(jobError) : new Error("Could not save the jobs.");
        }

        return normalizeTicket({
          id: input.id,
          ticket_date: input.date,
          vehicle: input.vehicle,
          completed_at: input.completedAt || null,
          paused_at: null,
          rti_at: input.rtiAt || null,
          created_at: new Date().toISOString(),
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

  const THEME_BARS = {
    slate: "#3A4654",
    navy: "#0E2744",
    charcoal: "#2C2C2C",
    black: "#111111",
    purple: "#3B2A5A",
    green: "#0f3d2e"
  };

  const THEME_CHOICES = [
    { id: "navy", name: "Navy" },
    { id: "charcoal", name: "Charcoal & orange" },
    { id: "black", name: "Black & red" },
    { id: "slate", name: "Slate & blue" },
    { id: "purple", name: "Purple" },
    { id: "green", name: "Original green" }
  ];

  function currentTheme() {
    const id = document.documentElement.getAttribute("data-theme") || "slate";
    return THEME_BARS[id] ? id : "slate";
  }

  function applyTheme(id) {
    if (!THEME_BARS[id]) id = "slate";
    document.documentElement.setAttribute("data-theme", id);
    try { localStorage.setItem("work-order-theme", id); } catch (error) { /* storage can be blocked */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_BARS[id]);
  }

  function applySavedTheme() {
    let id = "slate";
    try {
      const saved = localStorage.getItem("work-order-theme");
      if (saved && THEME_BARS[saved]) id = saved;
    } catch (error) { /* keep the default scheme */ }
    applyTheme(id);
  }

  function cameraSmileyEnabled() {
    try { return localStorage.getItem("work-order-camera-smiley") !== "off"; }
    catch (error) { return true; }
  }

  function cameraSmileyNode() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("width", "55");
    svg.setAttribute("height", "55");
    svg.setAttribute("aria-hidden", "true");
    const face = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    face.setAttribute("cx", "32");
    face.setAttribute("cy", "32");
    face.setAttribute("r", "30");
    face.setAttribute("fill", "#FFD60A");
    face.setAttribute("stroke", "#E6B800");
    face.setAttribute("stroke-width", "2");
    const leftEye = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    leftEye.setAttribute("cx", "22");
    leftEye.setAttribute("cy", "26");
    leftEye.setAttribute("r", "3.4");
    leftEye.setAttribute("fill", "#1C2430");
    const rightEye = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    rightEye.setAttribute("cx", "42");
    rightEye.setAttribute("cy", "26");
    rightEye.setAttribute("r", "3.4");
    rightEye.setAttribute("fill", "#1C2430");
    const smile = document.createElementNS("http://www.w3.org/2000/svg", "path");
    smile.setAttribute("d", "M18 36c4 8 24 8 28 0");
    smile.setAttribute("fill", "none");
    smile.setAttribute("stroke", "#1C2430");
    smile.setAttribute("stroke-width", "3.2");
    smile.setAttribute("stroke-linecap", "round");
    svg.append(face, leftEye, rightEye, smile);
    const node = el("div", { class: "camera-smiley", "aria-hidden": "true" });
    node.append(svg);
    return node;
  }

  function syncCameraSmiley() {
    let node = document.querySelector(".camera-smiley");
    if (!node) {
      node = cameraSmileyNode();
      document.body.append(node);
    }
    node.classList.toggle("is-on", cameraSmileyEnabled());
  }

  function cameraSmileyToggle() {
    const box = el("input", {
      type: "checkbox",
      "aria-label": "Camera smiley"
    });
    box.checked = cameraSmileyEnabled();
    box.addEventListener("click", (event) => event.stopPropagation());
    box.addEventListener("change", () => {
      try {
        localStorage.setItem("work-order-camera-smiley", box.checked ? "on" : "off");
      } catch (error) { /* storage can be blocked */ }
      syncCameraSmiley();
    });
    const row = el("label", { class: "smiley-toggle" }, [
      el("span", { text: "Camera smiley" }),
      box
    ]);
    row.addEventListener("click", (event) => event.stopPropagation());
    return row;
  }

  function themeMark(on) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("class", "theme-check" + (on ? " is-on" : ""));
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M4 10.5 8 14.5 16 6");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2.4");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function themeChoices() {
    const grid = el("div", { class: "theme-grid", role: "radiogroup", "aria-label": "Color scheme" });
    const group = el("section", { class: "menu-card" }, [
      el("p", { class: "menu-section", text: "Appearance" }),
      grid,
      cameraSmileyToggle()
    ]);
    function paint() {
      const current = currentTheme();
      group.querySelectorAll(".theme-chip").forEach((button) => {
        const on = button.getAttribute("data-theme-id") === current;
        button.classList.toggle("is-current", on);
        button.setAttribute("aria-checked", on ? "true" : "false");
        const mark = button.querySelector(".theme-check");
        if (mark) mark.classList.toggle("is-on", on);
      });
    }
    THEME_CHOICES.forEach((theme) => {
      const button = el("button", {
        type: "button",
        class: "theme-chip",
        role: "radio",
        "data-theme-id": theme.id
      }, [
        el("span", { class: "theme-swatch", "data-swatch": theme.id, "aria-hidden": "true" }),
        el("span", { class: "theme-name", text: theme.name }),
        themeMark(false)
      ]);
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        applyTheme(theme.id);
        paint();
      });
      grid.append(button);
    });
    group.addEventListener("click", (event) => event.stopPropagation());
    paint();
    return group;
  }

  function applyRouteActive(bar) {
    if (!bar) return;
    const route = currentRoute();
    bar.querySelectorAll(".is-active").forEach((node) => {
      node.classList.remove("is-active");
      node.removeAttribute("aria-current");
    });
    let current = null;
    if (route.name === "history") current = bar.querySelector(".top-home");
    else if (route.name === "new") current = bar.querySelector("[data-nav='add']");
    else if (route.name === "daily") current = bar.querySelector("[data-nav='daily']");
    else if (route.name === "invites") current = bar.querySelector(".menu-button");
    if (!current) return;
    current.classList.add("is-active");
    current.setAttribute("aria-current", "page");
  }

  let closeOpenMenu = function () {};

  function menuControl(items) {
    const panel = el("div", { class: "menu-panel", hidden: true, role: "menu" });
    items.forEach((item) => panel.append(item));
    const onMenu = currentRoute().name === "invites";
    const button = el("button", {
      type: "button",
      class: "top-button menu-button" + (onMenu ? " is-active" : ""),
      text: "Menu",
      "aria-haspopup": "true",
      "aria-expanded": "false",
      "aria-current": onMenu ? "page" : false
    });
    const wrap = el("div", { class: "menu" }, [button, panel]);
    function onOutside(event) {
      if (!wrap.contains(event.target)) close();
    }
    function onKey(event) {
      if (event.key === "Escape") close();
    }
    function close() {
      panel.hidden = true;
      panel.setAttribute("hidden", "");
      button.setAttribute("aria-expanded", "false");
      document.removeEventListener("click", onOutside);
      document.removeEventListener("keydown", onKey);
      applyRouteActive(button.closest(".topbar"));
    }
    function open() {
      panel.hidden = false;
      panel.removeAttribute("hidden");
      button.setAttribute("aria-expanded", "true");
      const bar = button.closest(".topbar");
      if (bar) {
        bar.querySelectorAll(".is-active").forEach((node) => {
          node.classList.remove("is-active");
          node.removeAttribute("aria-current");
        });
      }
      button.classList.add("is-active");
      button.setAttribute("aria-current", "page");
      document.addEventListener("click", onOutside);
      document.addEventListener("keydown", onKey);
    }
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (panel.hidden) open();
      else close();
    });
    panel.addEventListener("click", () => close());
    closeOpenMenu = close;
    return wrap;
  }

  function topbar() {
    closeOpenMenu();
    closeOpenMenu = function () {};
    const signedIn = Boolean(state.session);
    const route = currentRoute();
    const onHome = route.name === "history";
    const onAdd = route.name === "new";
    const onDaily = route.name === "daily";
    const actions = [
      el("a", {
        class: "top-link top-home" + (onHome ? " is-active" : ""),
        href: "#",
        text: "Home",
        "aria-current": onHome ? "page" : false
      })
    ];
    if (signedIn && !state.passwordSetup) {
      actions.push(el("a", {
        class: "top-link" + (onDaily ? " is-active" : ""),
        href: "#daily",
        text: "Daily",
        "data-nav": "daily",
        "aria-current": onDaily ? "page" : false
      }));
    }
    if (signedIn && !state.passwordSetup) {
      actions.push(el("button", {
        type: "button",
        class: "top-link" + (onAdd ? " is-active" : ""),
        text: "Add ticket",
        "data-nav": "add",
        "aria-current": onAdd ? "page" : false,
        onclick: () => openPhotoChoices(null)
      }));
    }
    const menuItems = [];
    if (signedIn) {
      menuItems.push(goalMenu());
      menuItems.push(themeChoices());
    }
    if (signedIn) {
      const account = el("section", { class: "menu-card menu-account" }, [
        el("p", { class: "menu-section", text: "Account" })
      ]);
      if (!state.passwordSetup && route.name !== "invites") {
        account.append(el("a", {
          href: "#invites",
          class: "menu-account-link",
          role: "menuitem",
          text: "Invite someone"
        }));
      }
      account.append(el("button", {
        type: "button",
        class: "menu-signout",
        role: "menuitem",
        text: "Sign out",
        onclick: onSignOut
      }));
      menuItems.push(account);
    }
    menuItems.push(el("p", { class: "menu-version", text: Logic.releaseLabel(85) }));
    if (menuItems.length) actions.push(menuControl(menuItems));
    return el("header", { class: "topbar" }, [
      el("a", { class: "brand", href: "#", "aria-label": "Flagged time" }, [
        el("img", { class: "brand-mark", src: "icon.svg?v=20261203g", alt: "", width: "28", height: "28" }),
        el("span", { class: "brand-name", text: "Flagged time" })
      ]),
      signedIn ? weekGoalCard(true) : null,
      el("div", { class: "top-actions" }, actions)
    ]);
  }

  function shell(content, options) {
    const parts = Array.isArray(content) ? content : [content];
    const narrow = options && options.narrow;
    const mainClass = narrow ? "wrap wrap-narrow" : options && options.wide ? "wrap wrap-dual" : "wrap";
    return el("div", { class: "page" }, [
      topbar(),
      el("main", { class: mainClass }, [
        el("p", { class: "banner", role: "alert", "data-error": "true", text: state.error || "" }),
        el("p", { class: "status", role: "status", "data-status": "true", text: state.status || "" }),
        el("p", { class: "notice", "data-notice": "true", text: state.notice || "" }),
        state.photoChoice ? el("div", { class: "photo-choice" }, [
          el("button", { type: "button", class: "button-small", text: "Retake", onclick: () => openPhotoChoices(null) }),
          el("a", { class: "button-small", href: "#new", text: "Add manually" })
        ]) : null,
        photoSheets(),
        ...parts,
        legalNote()
      ])
    ]);
  }

  function legalNote() {
    return el("p", {
      class: "legal-note",
      text: "Personal tool, not affiliated with Firestone. This account stores the vehicle year, make, and model, the job names, and the hours. Photos are not saved. Only a blocked copy may be sent to the reader, and it is not stored. The customer area is blocked on this phone before the photo is read."
    });
  }

  function renderStaticMessage(title, message) {
    document.title = title + " · Work orders";
    mount(el("div", { class: "page" }, [
      topbar(),
      el("main", { class: "wrap wrap-narrow" }, [
        el("section", { class: "card" }, [
          el("h1", { text: title }),
          el("p", { text: message }),
          legalNote()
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
      name: "email",
      type: "email",
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: "false",
      required: true,
      maxlength: "200"
    });
    const password = el("input", {
      id: "sign-in-password",
      name: "password",
      type: "password",
      autocomplete: "current-password",
      required: true,
      maxlength: "200"
    });
    const submit = el("button", { class: "button-primary", type: "submit", text: "Sign in" });
    const forgot = el("button", { type: "button", class: "text-button forgot-password", text: "Forgot password?" });
    const form = el("form", {
      id: "sign-in-form",
      class: "card auth-form",
      method: "post",
      action: location.pathname
    }, [
      el("h1", { text: "Sign in" }),
      el("p", { class: "lede", text: "Use the account set up for this checklist." }),
      el("label", { class: "field" }, [el("span", { text: "Email" }), email]),
      el("label", { class: "field" }, [el("span", { text: "Password" }), password]),
      submit,
      forgot,
      el("button", {
        type: "button",
        class: "text-button auth-switch",
        text: "Have an invite? Create account",
        onclick: () => {
          state.authChoice = "signup";
          state.inviteStatus = state.inviteCode ? state.inviteStatus : "";
          render();
        }
      })
    ]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.saving) return;
      state.saving = true;
      submit.disabled = true;
      setError("");
      setStatus("");
      state.notice = "";
      try {
        await state.api.signIn(email.value, password.value);
        state.saving = false;
      } catch (error) {
        state.saving = false;
        submit.disabled = false;
        setError(error.message || "Could not sign in.");
      }
    });
    forgot.addEventListener("click", async () => {
      const emailValue = email.value.trim();
      if (!emailValue) {
        setError("Enter your email, then choose Forgot password.");
        return;
      }
      setError("");
      setStatus("Sending…");
      try {
        await state.api.resetPassword(emailValue);
        state.notice = "Check your email for a link to set a new password.";
        setStatus("");
        const notice = document.querySelector("[data-notice]");
        if (notice) notice.textContent = state.notice;
      } catch (error) {
        setStatus("");
        setError(error.message || "Could not send the reset link.");
      }
    });
    return shell(form, { narrow: true });
  }

  function passwordPair(prefix) {
    const password = el("input", {
      id: prefix + "-password",
      name: "new-password",
      type: "password",
      autocomplete: "new-password",
      required: true,
      minlength: "8",
      maxlength: "200"
    });
    const confirm = el("input", {
      id: prefix + "-confirm",
      name: "confirm-password",
      type: "password",
      autocomplete: "new-password",
      required: true,
      minlength: "8",
      maxlength: "200"
    });
    return { password, confirm };
  }

  function readNewPassword(password, confirm) {
    if (password.value.length < 8) throw new Error("Use at least 8 characters.");
    if (password.value !== confirm.value) throw new Error("Those passwords do not match.");
    return password.value;
  }

  function drawSetPassword() {
    document.title = "Set your password · Work orders";
    const fields = passwordPair("set");
    const submit = el("button", { class: "button-primary", type: "submit", text: "Save password" });
    const form = el("form", {
      id: "set-password-form",
      class: "card auth-form",
      method: "post",
      action: location.pathname
    }, [
      el("h1", { text: "Set your password" }),
      el("p", { class: "lede", text: "Choose a password for this checklist." }),
      el("label", { class: "field" }, [el("span", { text: "Password" }), fields.password]),
      el("label", { class: "field" }, [el("span", { text: "Confirm password" }), fields.confirm]),
      submit
    ]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.saving) return;
      let password;
      try {
        password = readNewPassword(fields.password, fields.confirm);
      } catch (error) {
        setError(error.message);
        return;
      }
      state.saving = true;
      submit.disabled = true;
      setError("");
      try {
        await state.api.updatePassword(password);
        state.passwordSetup = false;
        state.saving = false;
        state.notice = "";
        clearAuthFromUrl();
        if (location.hash) location.hash = "";
        else render({ resetScroll: true });
        refresh();
      } catch (error) {
        state.saving = false;
        submit.disabled = false;
        setError(error.message || "Could not save the password.");
      }
    });
    return shell(form, { narrow: true });
  }

  function drawSignUp() {
    document.title = "Sign up · Work orders";
    const email = el("input", {
      id: "sign-up-email",
      name: "email",
      type: "email",
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: "false",
      required: true,
      maxlength: "200"
    });
    const fields = passwordPair("sign-up");
    const invite = el("input", {
      id: "sign-up-invite",
      name: "invite",
      type: "text",
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: "false",
      required: true,
      maxlength: "500",
      value: state.inviteCode || "",
      placeholder: "Paste the invite link or code"
    });
    const submit = el("button", { class: "button-primary", type: "submit", text: "Create account" });
    const form = el("form", {
      id: "sign-up-form",
      class: "card auth-form",
      method: "post",
      action: location.pathname
    }, [
      el("h1", { text: "Sign up" }),
      el("p", { class: "lede", text: "This invite creates one account." }),
      el("label", { class: "field" }, [el("span", { text: "Invite" }), invite]),
      el("label", { class: "field" }, [el("span", { text: "Email" }), email]),
      el("label", { class: "field" }, [el("span", { text: "Password" }), fields.password]),
      el("label", { class: "field" }, [el("span", { text: "Confirm password" }), fields.confirm]),
      submit,
      el("button", {
        type: "button",
        class: "text-button auth-switch",
        text: "Already have an account? Log in",
        onclick: () => {
          clearInviteFromUrl();
          Logic.forgetInviteCode();
          state.inviteCode = "";
          state.authChoice = "signin";
          render();
        }
      })
    ]);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.saving) return;
      let password;
      let inviteCode;
      try {
        password = readNewPassword(fields.password, fields.confirm);
        inviteCode = Logic.extractInviteCode(invite.value);
        if (!inviteCode) throw new Error("Paste the invite link or the code.");
      } catch (error) {
        setError(error.message);
        return;
      }
      state.saving = true;
      submit.disabled = true;
      setError("");
      try {
        state.inviteCode = inviteCode;
        const result = await state.api.signUp(email.value, password, inviteCode);
        state.saving = false;
        submit.disabled = false;
        clearInviteFromUrl();
        Logic.forgetInviteCode();
        state.inviteCode = "";
        state.authChoice = "signin";
        if (!result || !result.session) {
          state.notice = "Check your email to confirm the account. Then sign in.";
          render();
        }
      } catch (error) {
        state.saving = false;
        submit.disabled = false;
        const message = error.message || "Could not create the account.";
        if (/invite/i.test(message)) setError("This invite is missing, used, or expired.");
        else setError(message);
      }
    });
    return shell(form, { narrow: true });
  }

  function jobTimeNode(ticket, job) {
    return el("span", { class: "job-time", text: Logic.jobCheckTime(job, ticket.date) });
  }

  function paintJobTime(ticket, job, row) {
    const label = row && row.querySelector(".job-check");
    if (!label) return;
    const text = Logic.jobCheckTime(job, ticket.date);
    let node = label.querySelector(".job-time");
    if (!node) {
      node = el("span", { class: "job-time" });
      label.append(node);
    }
    node.textContent = text;
  }

  function historyTicketLink(ticket) {
    return el("div", {
      class: "ticket-link",
      "data-ticket-id": ticket.id
    }, [
      el("a", { class: "vehicle ticket-open", href: "#" + ticket.id, text: ticket.vehicle }),
      el("span", { class: "meta" }, [
        dateTap(ticket, { short: true }),
        " · " + Logic.progressLabel(ticket)
      ]),
      Logic.ticketTimeLine(ticket) ? el("span", { class: "ticket-times", text: Logic.ticketTimeLine(ticket) }) : null,
      el("a", {
        class: "hrs ticket-open",
        href: "#" + ticket.id,
        text: Logic.formatHours(Logic.ticketTenths(ticket)) + " hrs"
      })
    ]);
  }

  function goalStorageKey() {
    const user = state.session && state.session.user;
    return "work-order-week-goal:" + (user && user.id ? user.id : "local");
  }

  function readGoalHours() {
    let raw = "";
    try { raw = localStorage.getItem(goalStorageKey()) || ""; } catch (error) { raw = ""; }
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 1 || value > 80) return 40;
    return Math.round(value * 10) / 10;
  }

  function writeGoalHours(raw) {
    const value = Math.round(Number(raw) * 10) / 10;
    const hours = Number.isFinite(value) && value >= 1 && value <= 80 ? value : readGoalHours();
    try { localStorage.setItem(goalStorageKey(), String(hours)); } catch (error) { /* storage can be blocked */ }
    document.querySelectorAll("[data-week-goal]").forEach((node) => {
      paintWeekGoal(node, node.classList.contains("week-goal-compact"));
    });
    return hours;
  }

  function goalMenu() {
    const input = el("input", {
      class: "goal-input",
      type: "number",
      inputmode: "decimal",
      min: "1",
      max: "80",
      step: "0.1",
      value: String(readGoalHours()),
      "aria-label": "Weekly goal"
    });
    input.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("change", () => {
      input.value = String(writeGoalHours(input.value));
    });
    const group = el("section", { class: "menu-card" }, [
      el("p", { class: "menu-section", text: "Weekly goal" }),
      el("label", { class: "goal-field" }, [
        el("span", { class: "menu-row-label", text: "Weekly goal" }),
        el("span", { class: "goal-edit" }, [input, el("span", { text: "hrs" })])
      ])
    ]);
    group.addEventListener("click", (event) => event.stopPropagation());
    return group;
  }

  function boltIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "goal-bolt");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M13 2 4 14h6.5L10 22l10-14h-6.5L13 2z");
    path.setAttribute("fill", "currentColor");
    svg.append(path);
    return svg;
  }

  function weekGoalModel() {
    const hours = Logic.weekHours(state.tickets, new Date());
    const goal = readGoalHours();
    const status = Logic.goalStatus(hours.paidTenths, goal);
    return { hours: hours, goal: goal, status: status };
  }

  function flameIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "goal-flame");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M12 2s5 4.2 5 9a5 5 0 0 1-10 0c0-1.6.7-3 1.6-4.2C9 8.6 10 10 10 10s1.2-2.4 2-8z");
    path.setAttribute("fill", "currentColor");
    svg.append(path);
    return svg;
  }

  function celebrateTier(sunday, tier) {
    if (!tier || !sunday) return false;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    const key = "work-order-tier:" + sunday + ":" + tier.id;
    try {
      if (sessionStorage.getItem(key)) return false;
      sessionStorage.setItem(key, "1");
    } catch (error) {
      return false;
    }
    if (navigator.vibrate) {
      try { navigator.vibrate([18, 40, 18]); } catch (error) { /* haptics are optional */ }
    }
    return true;
  }

  function confettiBurst() {
    const burst = el("div", { class: "goal-confetti", "aria-hidden": "true" });
    for (let i = 0; i < 14; i += 1) {
      const bit = el("span", {});
      bit.style.setProperty("--i", String(i));
      burst.append(bit);
    }
    return burst;
  }

  function toggleGoalCountdown() {
    goalView = GOAL_VIEWS[(GOAL_VIEWS.indexOf(goalView) + 1) % GOAL_VIEWS.length];
    document.querySelectorAll("[data-week-goal]").forEach((node) => {
      paintWeekGoal(node, node.classList.contains("week-goal-compact"));
    });
  }

  function goalFace(model, compact, countdown) {
    const paid = Logic.formatHours(model.hours.paidTenths);
    const open = Logic.formatHours(model.hours.openTenths);
    const status = model.status;
    const tierName = status.tier ? status.tier.name : "";
    if (countdown === "countdown") {
      const line = status.next
        ? Logic.formatHours(status.remainTenths) + " hrs to " + (status.tier ? status.next.name : "40")
        : tierName;
      return el("div", { class: "week-goal-face week-goal-back", "data-view": "countdown" }, [
        el("p", { class: "week-goal-kicker", text: "Countdown" }),
        el("strong", { text: line })
      ]);
    }
    if (countdown === "daily") {
      const day = model.day;
      const dailyFill = el("div", { class: "week-goal-fill" });
      dailyFill.style.width = (day.fill * 100) + "%";
      const dailyKids = [
        el("div", { class: "week-goal-row" }, [
          el("span", { text: compact ? "Today" : "Flagged today" }),
          el("strong", { class: "week-goal-amount", text: Logic.formatHours(day.flaggedTenths) + " / " + Logic.formatGoalNumber(day.goalHours) + " hrs" })
        ]),
        el("div", { class: "week-goal-track", "aria-hidden": "true" }, [dailyFill])
      ];
      if (!compact) {
        dailyKids.push(el("p", { class: "week-goal-open", text: "+" + Logic.formatHours(day.openTenths) + " open" }));
      }
      return el("div", { class: "week-goal-face week-goal-daily" + (day.met ? " is-day-met" : ""), "data-view": "daily" }, dailyKids);
    }
    const fill = el("div", { class: "week-goal-fill" });
    fill.style.width = (status.fill * 100) + "%";
    const kids = [
      el("div", { class: "week-goal-row" }, [
        el("span", { text: compact ? "Flagged" : "Flagged this week" }),
        el("strong", { class: "week-goal-amount", text: paid + " / " + Logic.formatGoalNumber(model.goal) + " hrs" })
      ]),
      el("div", { class: "week-goal-track", "aria-hidden": "true" }, [fill])
    ];
    if (status.tier) kids.push(el("span", { class: "week-goal-badge", text: tierName }));
    if (status.overTenths > 0) {
      kids.push(el("span", { class: "week-goal-chip", text: "+" + Logic.formatHours(status.overTenths) + " over" }));
    }
    if (!compact && model.report.streak > 0) {
      const count = model.report.streak;
      kids.push(el("p", { class: "week-goal-meta" }, [
        flameIcon(),
        el("span", { text: count + (count === 1 ? "-week streak" : "-week streak") })
      ]));
    }
    if (!compact) {
      kids.push(el("p", { class: "week-goal-open", text: "+" + open + " open" }));
    }
    return el("div", { class: "week-goal-face week-goal-front", "data-view": "weekly" }, kids);
  }

  function goalViewDots() {
    return el("div", { class: "week-goal-dots", "aria-hidden": "true" }, GOAL_VIEWS.map((view) => {
      return el("span", { class: "week-goal-dot" + (view === goalView ? " is-active" : ""), "data-dot": view });
    }));
  }

  function paintWeekGoal(node, compact) {
    const hours = Logic.weekHours(state.tickets, new Date());
    const goal = readGoalHours();
    const status = Logic.goalStatus(hours.paidTenths, goal);
    const report = Logic.goalReport(state.tickets, goal, new Date());
    const today = Logic.dayHours(state.tickets, new Date());
    const dailyGoal = Logic.dailyGoalHours(goal);
    const dailyGoalTenths = Math.round(dailyGoal * 10);
    const day = {
      flaggedTenths: today.flaggedTenths,
      openTenths: today.openTenths,
      goalHours: dailyGoal,
      fill: dailyGoalTenths > 0 ? Math.max(0, Math.min(1, today.flaggedTenths / dailyGoalTenths)) : 0,
      met: dailyGoalTenths > 0 && today.flaggedTenths >= dailyGoalTenths
    };
    const model = { hours: hours, goal: goal, status: status, report: report, day: day };
    const tier = status.tier;
    // Tiers, glow and celebrations belong to the weekly and countdown views.
    const weeklyView = goalView !== "daily";
    const celebrate = weeklyView && celebrateTier(hours.sunday, tier);
    node.classList.toggle("is-boosted", weeklyView && Boolean(tier));
    node.classList.toggle("is-tier-boost", weeklyView && tier && tier.id === "boost");
    node.classList.toggle("is-tier-super", weeklyView && tier && tier.id === "super");
    node.classList.toggle("is-tier-over", weeklyView && tier && tier.id === "over");
    node.classList.toggle("is-countdown", goalView === "countdown");
    node.classList.toggle("is-day-met", goalView === "daily" && day.met);
    node.setAttribute("data-goal-view", goalView);
    node.classList.toggle("is-celebrate", celebrate);
    node.classList.toggle("week-goal-compact", compact);
    const paid = Logic.formatHours(hours.paidTenths);
    let label;
    let nextLabel;
    if (goalView === "daily") {
      label = "Flagged today: " + Logic.formatHours(day.flaggedTenths) + " of " + Logic.formatHours(dailyGoalTenths)
        + " hrs daily goal. " + Logic.formatHours(day.openTenths) + " hrs open today";
      nextLabel = "show the week";
    } else if (goalView === "weekly") {
      label = "Flagged this week: " + paid + " of " + Logic.formatGoalNumber(goal) + " hrs weekly goal";
      nextLabel = "show the countdown";
    } else {
      label = "Countdown. " + (status.next
        ? Logic.formatHours(status.remainTenths) + " hours to " + (tier ? status.next.name : "40")
        : (tier ? tier.name : "Flagged this week"));
      nextLabel = "show today";
    }
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    node.removeAttribute("aria-pressed");
    node.setAttribute("aria-label", label + ". Tap to " + nextLabel + ".");
    const faces = el("div", { class: "week-goal-flip" }, [
      goalFace(model, compact, "daily"),
      goalFace(model, compact, "weekly"),
      goalFace(model, compact, "countdown")
    ]);
    Array.from(faces.children).forEach((face) => {
      face.setAttribute("aria-hidden", face.getAttribute("data-view") === goalView ? "false" : "true");
    });
    const kids = [faces];
    if (!compact) kids.push(goalViewDots());
    if (celebrate) kids.push(confettiBurst());
    node.replaceChildren(...kids);
    if (celebrate) {
      window.setTimeout(() => node.classList.remove("is-celebrate"), 900);
    }
  }

  function weekGoalCard(compact) {
    const node = el("div", {
      class: "week-goal" + (compact ? " week-goal-compact" : ""),
      "data-week-goal": compact ? "compact" : "home"
    });
    node.addEventListener("click", (event) => {
      event.preventDefault();
      toggleGoalCountdown();
    });
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggleGoalCountdown();
    });
    paintWeekGoal(node, compact);
    return node;
  }

  function historyBlocks() {
    const blocks = [
      el("div", { class: "page-head" }, [
        el("h1", { text: "Tickets" })
      ]),
      weekGoalCard(false)
    ];
    if (!state.tickets.length) {
      blocks.push(el("p", { text: "No tickets yet." }));
      blocks.push(el("button", {
        type: "button",
        class: "button-primary",
        text: "Add ticket",
        onclick: () => openPhotoChoices(null)
      }));
      blocks.push(el("a", { class: "text-button", href: "#new", text: "Add manually" }));
      return blocks;
    }
    const paid = new Map(Logic.paidWeeks(state.tickets).map((week) => [week.sunday, week]));
    const open = Logic.openTickets(state.tickets);
    blocks.push(el("div", { class: "week-spotlight" }, [
      el("p", { class: "spotlight-label", text: "Open" }),
      el("p", { class: "spotlight-hours", text: Logic.formatHours(Logic.openTenths(state.tickets)) + " hrs" })
    ]));
    if (open.length) {
      const section = el("section", { class: "week" }, [
        el("header", { class: "week-head" }, [
          el("h2", { text: "Open tickets" })
        ])
      ]);
      open.forEach((ticket) => section.append(historyTicketLink(ticket)));
      blocks.push(section);
    }
    const waiting = Logic.waitingTickets(state.tickets);
    blocks.push(el("div", { class: "week-spotlight week-spotlight-wait" }, [
      el("p", { class: "spotlight-label", text: "Waiting for pickup" }),
      el("p", { class: "spotlight-hours", text: Logic.formatHours(Logic.waitingTenths(state.tickets)) + " hrs" })
    ]));
    if (waiting.length) {
      const section = el("section", { class: "week" }, [
        el("header", { class: "week-head" }, [
          el("h2", { text: "Waiting for pickup" }),
          el("p", { class: "week-total", text: Logic.formatHours(Logic.waitingTenths(state.tickets)) + " hrs waiting for pickup" })
        ])
      ]);
      waiting.forEach((ticket) => section.append(historyTicketLink(ticket)));
      blocks.push(section);
    }
    const currentSunday = Logic.currentPayWeekSunday(new Date());
    const isCurrent = (week) => !currentSunday || week.sunday >= currentSunday;
    const isPast = (week) => Boolean(currentSunday) && week.sunday < currentSunday;
    appendPaidSections(blocks, "RTI", Logic.groupRtiByPayWeek(state.tickets).filter(isCurrent), paid, "RTI");
    appendPaidSections(blocks, "Completed", Logic.groupCompletedByPayWeek(state.tickets).filter(isCurrent), paid, "Completed");
    const past = pastWeeksDisclosure(
      Logic.groupRtiByPayWeek(state.tickets).filter(isPast),
      Logic.groupCompletedByPayWeek(state.tickets).filter(isPast),
      paid
    );
    if (past) blocks.push(past);
    return blocks;
  }

  // Past weeks on Home: one collapsed row after this week's paid sections.
  // Expanding it lists prior weeks, newest first; each week expands its tickets.
  let pastWeeksOpen = false;
  const openPastWeeks = new Set();

  function pastChevron() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "past-chevron");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M7.5 5 12.5 10 7.5 15");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2.4");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function pastWeeksDisclosure(rtiWeeks, completedWeeks, paid) {
    const sundays = [];
    rtiWeeks.concat(completedWeeks).forEach((week) => {
      if (!sundays.includes(week.sunday)) sundays.push(week.sunday);
    });
    if (!sundays.length) return null;
    sundays.sort((a, b) => b.localeCompare(a));
    const details = el("details", { class: "past-weeks", open: pastWeeksOpen });
    details.append(el("summary", { class: "past-weeks-summary" }, [
      el("span", { class: "past-weeks-title", text: "Past weeks" }),
      el("span", { class: "past-weeks-count", text: sundays.length + (sundays.length === 1 ? " week" : " weeks") }),
      pastChevron()
    ]));
    details.addEventListener("toggle", () => {
      pastWeeksOpen = details.open;
    });
    const list = el("div", { class: "past-weeks-list" });
    sundays.forEach((sunday) => {
      const totals = paid.get(sunday) || { paidTenths: 0, completedTenths: 0, rtiTenths: 0 };
      const week = el("details", { class: "past-week", open: openPastWeeks.has(sunday) });
      week.append(el("summary", { class: "past-week-summary" }, [
        el("span", { class: "past-week-range" }, [
          el("span", { class: "past-week-dates", text: Logic.payWeekRangeShort(sunday) }),
          (totals.completedTenths > 0 && totals.rtiTenths > 0) ? el("span", {
            class: "past-week-split",
            text: "Completed " + Logic.formatHours(totals.completedTenths) + " · RTI " + Logic.formatHours(totals.rtiTenths)
          }) : null
        ]),
        el("span", { class: "past-week-total", text: Logic.formatHours(totals.paidTenths) + " hrs" }),
        pastChevron()
      ]));
      week.addEventListener("toggle", () => {
        if (week.open) openPastWeeks.add(sunday);
        else openPastWeeks.delete(sunday);
      });
      const rti = rtiWeeks.find((item) => item.sunday === sunday);
      const completed = completedWeeks.find((item) => item.sunday === sunday);
      const both = Boolean(rti && completed);
      [["RTI", rti], ["Completed", completed]].forEach((pair) => {
        const group = pair[1];
        if (!group) return;
        const section = el("section", { class: "week past-week-group" });
        if (both) {
          section.append(el("p", {
            class: "past-week-kind",
            text: pair[0] + " " + Logic.formatHours(group.totalTenths) + " hrs"
          }));
        }
        Logic.sortClosedTickets(group.tickets).forEach((ticket) => section.append(historyTicketLink(ticket)));
        week.append(section);
      });
      list.append(week);
    });
    details.append(list);
    return details;
  }

  function appendPaidSections(blocks, title, weeks, paid, kindLabel) {
    if (!weeks.length) return;
    blocks.push(el("h2", { class: "section-title", text: title }));
    weeks.forEach((week) => {
      const totals = paid.get(week.sunday) || { paidTenths: week.totalTenths, completedTenths: 0, rtiTenths: 0 };
      const section = el("section", { class: "week" }, [
        el("header", { class: "week-head" }, [
          el("h2", { text: week.label }),
          el("p", { class: "week-total", text: "Paid " + Logic.formatHours(totals.paidTenths) + " hrs" }),
          el("p", {
            class: "week-break",
            text: "Completed " + Logic.formatHours(totals.completedTenths) + " · RTI " + Logic.formatHours(totals.rtiTenths)
          }),
          el("p", { class: "week-total", text: kindLabel + " " + Logic.formatHours(week.totalTenths) + " hrs" })
        ])
      ]);
      Logic.sortClosedTickets(week.tickets).forEach((ticket) => section.append(historyTicketLink(ticket)));
      blocks.push(section);
    });
  }

  function drawHistory() {
    document.title = "Work orders";
    return shell(historyBlocks());
  }

  function dayCount(day) {
    const parts = [];
    if (day.finished) parts.push(day.finished + " finished");
    if (day.progress) parts.push(day.progress + " in progress");
    return parts.length ? parts.join(" · ") : "No cars";
  }

  function drawDaily(route) {
    document.title = "Daily · Work orders";
    const today = Logic.chicagoDate(new Date());
    const requested = route && route.sunday && Logic.parseCivilDate(route.sunday) ? route.sunday : today;
    const week = Logic.dailyWeek(state.tickets, requested);
    const currentSunday = Logic.payWeekSunday(today);
    const nextSunday = Logic.addDays(week.sunday, 7);
    const canNext = nextSunday <= currentSunday;
    const selected = route && route.day && week.days.some((day) => day.date === route.day) ? route.day : "";
    const nav = el("div", { class: "week-nav" }, [
      el("a", { class: "button-small", href: "#daily/" + Logic.addDays(week.sunday, -7), text: "Previous week" }),
      canNext
        ? el("a", { class: "button-small", href: "#daily/" + nextSunday, text: "Next week" })
        : el("span", { class: "button-small is-disabled", text: "Next week" })
    ]);
    const days = el("div", { class: "day-list" });
    week.days.forEach((day) => {
      const open = day.date === selected;
      const row = el("button", {
        type: "button",
        class: "day-row" + (open ? " is-open" : "") + (day.finishedTenths ? "" : " is-empty"),
        "aria-expanded": open ? "true" : "false",
        onclick: () => {
          location.hash = open ? "daily/" + week.sunday : "daily/" + week.sunday + "/" + day.date;
        }
      }, [
        el("span", { class: "day-name", text: day.heading }),
        el("span", { class: "day-meta", text: dayCount(day) }),
        el("span", { class: "day-hrs", text: Logic.formatHours(day.finishedTenths) + " hrs" })
      ]);
      days.append(row);
      if (!open) return;
      if (!day.list.length) {
        days.append(el("p", { class: "day-empty", text: "No tickets this day." }));
        return;
      }
      day.list.forEach((ticket) => {
        const finished = Logic.ticketFinished(ticket);
        const total = Logic.ticketTenths(ticket);
        const done = Logic.doneTenths(ticket);
        const status = finished
          ? "Finished"
          : "In progress · " + Logic.formatHours(done) + " of " + Logic.formatHours(total);
        days.append(el("div", {
          class: "ticket-link day-ticket" + (finished ? "" : " is-progress")
        }, [
          el("a", { class: "vehicle ticket-open", href: "#" + ticket.id, text: ticket.vehicle }),
          el("span", { class: "meta" }, [
            dateTap(ticket, { short: true }),
            " · " + status
          ]),
          el("a", {
            class: "hrs ticket-open",
            href: "#" + ticket.id,
            text: Logic.formatHours(finished ? total : done) + " hrs"
          })
        ]));
      });
    });
    const weekProgress = week.progress ? " · " + week.progress + " in progress" : "";
    return shell([
      el("h1", { text: "Daily" }),
      el("p", { class: "lede", text: week.label + ". Totals count a vehicle only when every job is checked." }),
      nav,
      days,
      el("p", { class: "week-total", text: "Week " + Logic.formatHours(week.finishedTenths) + " hrs" }),
      el("p", { class: "week-break", text: week.finished + " finished" + weekProgress })
    ]);
  }

  function goHome() {
    if (location.hash && location.hash !== "#") {
      location.hash = "";
      return;
    }
    render();
  }

  function allJobsChecked(ticket) {
    return ticket.jobs.length > 0 && ticket.jobs.every((job) => job.checked);
  }

  function askConfirm(message) {
    return new Promise((resolve) => {
      let settled = false;
      const yes = el("button", { type: "button", class: "button-primary", text: "Yes" });
      const no = el("button", { type: "button", class: "button-small", text: "No" });
      const dialog = el("div", {
        class: "confirm-layer",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": message
      }, [
        el("div", { class: "confirm-card" }, [
          el("p", { text: message }),
          el("div", { class: "confirm-actions" }, [yes, no])
        ])
      ]);
      function finish(value) {
        if (settled) return;
        settled = true;
        dialog.remove();
        resolve(value);
      }
      yes.addEventListener("click", () => finish(true));
      no.addEventListener("click", () => finish(false));
      dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") finish(false);
      });
      document.body.append(dialog);
      yes.focus();
    });
  }

  function askUncheck(name) {
    const label = "Uncheck " + (Logic.cleanText(name) || "this job") + "?";
    return new Promise((resolve) => {
      let settled = false;
      const returnFocus = document.activeElement;
      const uncheck = el("button", { type: "button", class: "button-primary", text: "Uncheck" });
      const cancel = el("button", { type: "button", class: "button-small", text: "Cancel" });
      const title = el("p", { id: "uncheck-title", text: label });
      const dialog = el("div", {
        class: "confirm-layer is-pop",
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": "uncheck-title"
      }, [
        el("div", { class: "confirm-card is-pop" }, [
          title,
          el("div", { class: "confirm-actions" }, [uncheck, cancel])
        ])
      ]);
      const buttons = [uncheck, cancel];
      function finish(value) {
        if (settled) return;
        settled = true;
        dialog.remove();
        if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
        resolve(value);
      }
      uncheck.addEventListener("click", () => finish(true));
      cancel.addEventListener("click", () => finish(false));
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) finish(false);
      });
      dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          finish(false);
          return;
        }
        if (event.key !== "Tab") return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
      document.body.append(dialog);
      cancel.focus();
    });
  }

  function askChoice(message, choices) {
    return new Promise((resolve) => {
      let settled = false;
      const buttons = choices.map((choice) => {
        const button = el("button", {
          type: "button",
          class: choice.secondary ? "text-button auth-switch" : (choice.primary ? "button-primary" : "button-small"),
          text: choice.label
        });
        button.addEventListener("click", () => finish(choice.id));
        return button;
      });
      const dialog = el("div", {
        class: "confirm-layer",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": message
      }, [
        el("div", { class: "confirm-card" }, [
          el("p", { text: message }),
          el("div", { class: "confirm-actions" }, buttons)
        ])
      ]);
      function finish(value) {
        if (settled) return;
        settled = true;
        dialog.remove();
        resolve(value);
      }
      dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") finish("later");
      });
      document.body.append(dialog);
      if (buttons[0]) buttons[0].focus();
    });
  }

  async function offerFinish(ticket) {
    if (!allJobsChecked(ticket) || Logic.ticketList(ticket) !== "open") return;
    const choice = await askChoice("All jobs checked.", [
      { id: "complete", label: "Complete", primary: true },
      { id: "waiting", label: "Waiting for pickup" },
      { id: "rti", label: "RTI" },
      { id: "later", label: "Not now", secondary: true }
    ]);
    const now = new Date().toISOString();
    if (choice === "complete") {
      const finished = await persistFlags(ticket, { completedAt: now });
      if (finished) goHome();
      return;
    }
    if (choice === "waiting") await persistFlags(ticket, { pausedAt: now });
    if (choice === "rti") await persistFlags(ticket, { rtiAt: now });
  }

  async function persistFlags(ticket, fields) {
    const current = state.tickets.find((item) => item.id === ticket.id) || ticket;
    const previous = {
      completedAt: current.completedAt || null,
      pausedAt: current.pausedAt || null,
      rtiAt: current.rtiAt || null
    };
    if (Object.prototype.hasOwnProperty.call(fields, "completedAt")) current.completedAt = fields.completedAt || null;
    if (Object.prototype.hasOwnProperty.call(fields, "pausedAt")) current.pausedAt = fields.pausedAt || null;
    if (Object.prototype.hasOwnProperty.call(fields, "rtiAt")) current.rtiAt = fields.rtiAt || null;
    noteLocalEdit();
    setStatus("Saving…");
    try {
      await state.api.patchTicket(current.id, fields);
      setStatus("Saved");
      setError("");
      return true;
    } catch (error) {
      current.completedAt = previous.completedAt;
      current.pausedAt = previous.pausedAt;
      current.rtiAt = previous.rtiAt;
      setStatus("");
      setError(error.message || "Could not update the ticket.");
      return false;
    }
  }

  function persistCompleted(ticket, completedAt) {
    return persistFlags(ticket, { completedAt: completedAt || null });
  }

  function paintText(selector, text) {
    document.querySelectorAll(selector).forEach((node) => {
      node.textContent = text;
    });
  }

  function paintTotals(ticket) {
    const total = Logic.ticketTenths(ticket);
    const done = Logic.doneTenths(ticket);
    const left = total - done;
    const percent = total > 0 ? (done / total) * 100 : 0;
    paintText("[data-total]", Logic.formatHours(total));
    paintText("[data-done]", Logic.formatHours(done));
    paintText("[data-left]", Logic.formatHours(left));
    paintText("[data-progress]", Logic.progressLabel(ticket));
    document.querySelectorAll("[data-fill]").forEach((node) => {
      node.style.width = percent + "%";
    });
    document.querySelectorAll(".ticket-summary").forEach((node) => {
      node.setAttribute("aria-label", "Total " + Logic.formatHours(total) + " hours. Done " + Logic.formatHours(done) + ". Left " + Logic.formatHours(left) + ".");
    });
    document.querySelectorAll(".status-badge").forEach((node) => {
      node.textContent = Logic.statusLabel(ticket);
    });
  }

  function arrangeChecklist(list, jobs) {
    if (!list) return;
    const order = Logic.checklistOrder(jobs);
    const rows = new Map([...list.querySelectorAll(":scope > .job")].map((row) => [row.getAttribute("data-job-id"), row]));
    const before = new Map();
    rows.forEach((row, id) => before.set(id, row.getBoundingClientRect()));
    order.forEach((job) => {
      const row = rows.get(job.id);
      if (row) list.append(row);
    });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rows.forEach((row, id) => {
      const start = before.get(id);
      const end = row.getBoundingClientRect();
      const dy = start.top - end.top;
      if (reduced || Math.abs(dy) < 1) return;
      row.style.transition = "none";
      row.style.transform = "translate3d(0," + dy + "px,0)";
      row.getBoundingClientRect();
      row.style.transition = "transform 220ms ease";
      row.style.transform = "";
    });
  }

  function paintTicket(ticket) {
    for (const job of ticket.jobs) {
      const row = document.querySelector('[data-job-id="' + CSS.escape(job.id) + '"]');
      if (!row) continue;
      row.classList.toggle("is-checked", job.checked);
      const box = row.querySelector('input[type="checkbox"]');
      if (box) box.checked = job.checked;
      const name = row.querySelector(".job-name");
      if (name) name.textContent = job.name;
      paintJobTime(ticket, job, row);
      const hoursButton = row.querySelector(".hours-button");
      if (hoursButton) hoursButton.textContent = Logic.formatHours(job.tenths) + " hrs";
    }
    paintTotals(ticket);
  }

  function restoreCheckBox(row, checked) {
    const box = row && row.querySelector('input[type="checkbox"]');
    if (box) box.checked = checked;
  }

  async function undoPayState(ticket) {
    if (ticket.rtiAt) {
      const undo = await askConfirm("This ticket is RTI. Undo RTI?");
      if (!undo) return false;
      const cleared = await persistFlags(ticket, { rtiAt: null });
      if (!cleared) return false;
    }
    if (ticket.completedAt) {
      const reopen = await askConfirm("This ticket is complete. Reopen it?");
      if (!reopen) return false;
      const reopened = await persistCompleted(ticket, null);
      if (!reopened) return false;
    }
    return true;
  }

  async function confirmUncheck(ticket, job, row) {
    const ok = await askUncheck(job.name);
    if (!ok) {
      restoreCheckBox(row, true);
      return;
    }
    restoreCheckBox(row, false);
    await saveCheck(ticket, job, false, row);
  }

  async function saveCheck(ticket, job, next, row) {
    if (!next && (ticket.rtiAt || ticket.completedAt)) {
      const cleared = await undoPayState(ticket);
      if (!cleared) {
        restoreCheckBox(row, true);
        return;
      }
    }
    const finishing = next && Logic.ticketList(ticket) === "open" && ticket.jobs.length > 0 && ticket.jobs.every((item) => item === job || item.checked);
    const seq = (inflight.get(job.id) || 0) + 1;
    inflight.set(job.id, seq);
    noteLocalEdit();
    const previousAt = job.checkedAt || null;
    job.checked = next;
    job.checkedAt = next ? new Date().toISOString() : null;
    row.classList.toggle("is-checked", next);
    paintJobTime(ticket, job, row);
    paintTotals(ticket);
    arrangeChecklist(row.closest(".job-list"), ticket.jobs);
    setStatus("Saving…");
    let saved = false;
    try {
      await state.api.setJobChecked(job.id, next, job.checkedAt);
      if (inflight.get(job.id) !== seq) return;
      setStatus("Saved");
      setError("");
      saved = true;
    } catch (error) {
      if (inflight.get(job.id) !== seq) return;
      job.checked = !next;
      job.checkedAt = previousAt;
      paintJobTime(ticket, job, row);
      paintTicket(ticket);
      arrangeChecklist(row.closest(".job-list"), ticket.jobs);
      setStatus("");
      setError(error.message || "Could not save the check.");
    } finally {
      if (inflight.get(job.id) === seq) inflight.delete(job.id);
    }
    if (saved && finishing && allJobsChecked(ticket) && Logic.ticketList(ticket) === "open") {
      await offerMoveToToday(ticket);
      await offerFinish(ticket);
      if (currentRoute().name === "ticket") render();
    }
  }

  function calendarIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("class", "date-tap-icon");
    svg.setAttribute("aria-hidden", "true");
    const body = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    body.setAttribute("x", "3.5");
    body.setAttribute("y", "5");
    body.setAttribute("width", "17");
    body.setAttribute("height", "15");
    body.setAttribute("rx", "2");
    body.setAttribute("fill", "none");
    body.setAttribute("stroke", "currentColor");
    body.setAttribute("stroke-width", "2");
    const top = document.createElementNS("http://www.w3.org/2000/svg", "path");
    top.setAttribute("d", "M3.5 10h17M8 3.5v4M16 3.5v4");
    top.setAttribute("fill", "none");
    top.setAttribute("stroke", "currentColor");
    top.setAttribute("stroke-width", "2");
    top.setAttribute("stroke-linecap", "round");
    svg.append(body, top);
    return svg;
  }

  async function saveTicketDate(ticket, day) {
    if (state.saving) return false;
    if (!Logic.parseCivilDate(day)) {
      setError("Enter a date.");
      return false;
    }
    if (day === ticket.date) return true;
    if (Logic.isFutureCivilDate(day)) {
      setError("That date is in the future.");
      return false;
    }
    const previous = ticket.date;
    state.saving = true;
    noteLocalEdit();
    ticket.date = day;
    setStatus("Saving…");
    try {
      await state.api.patchTicket(ticket.id, { date: day });
      state.saving = false;
      setStatus("Saved");
      setError("");
      const route = currentRoute();
      if (route.name === "daily") {
        const next = "#daily/" + Logic.payWeekSunday(day) + "/" + day;
        if (location.hash !== next) {
          location.hash = next;
          return true;
        }
      }
      render();
      return true;
    } catch (error) {
      ticket.date = previous;
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not change the date.");
      render();
      return false;
    }
  }

  function dateTap(ticket, options) {
    const short = options && options.short;
    const label = short ? Logic.formatShortDate(ticket.date) : Logic.formatLongDate(ticket.date);
    const input = el("input", {
      type: "date",
      value: ticket.date,
      max: Logic.chicagoDate(new Date()),
      "aria-label": "Change the date this ticket counts on"
    });
    const control = el("label", { class: "date-tap" + (short ? " is-short" : "") }, [
      calendarIcon(),
      el("span", { class: "date-tap-text", text: label }),
      input
    ]);
    control.addEventListener("click", (event) => event.stopPropagation());
    input.addEventListener("change", () => {
      const day = input.value;
      if (!day || day === ticket.date) return;
      saveTicketDate(ticket, day).then((ok) => {
        if (!ok) input.value = ticket.date;
      });
    });
    return control;
  }

  async function offerMoveToToday(ticket) {
    const today = Logic.chicagoDate(new Date());
    if (!ticket || !ticket.date || ticket.date >= today) return;
    const choice = await askChoice("Move to today?", [
      { id: "today", label: "Move to today", primary: true },
      { id: "keep", label: "Keep " + Logic.formatShortDate(ticket.date), secondary: true }
    ]);
    if (choice !== "today") return;
    await saveTicketDate(ticket, today);
  }

  async function uncheckAll(ticket) {
    if (state.saving) return;
    if (ticket.jobs.every((job) => !job.checked)) return;
    const previousFlags = { rtiAt: ticket.rtiAt || null, completedAt: ticket.completedAt || null };
    if (previousFlags.rtiAt || previousFlags.completedAt) {
      const cleared = await undoPayState(ticket);
      if (!cleared) return;
    }
    const previous = ticket.jobs.map((job) => ({ checked: job.checked, checkedAt: job.checkedAt || null }));
    state.saving = true;
    noteLocalEdit();
    for (const job of ticket.jobs) {
      job.checked = false;
      job.checkedAt = null;
    }
    paintTicket(ticket);
    setStatus("Saving…");
    try {
      await state.api.setAllChecked(ticket.id, false);
      setStatus("Saved");
      setError("");
      render();
    } catch (error) {
      ticket.jobs.forEach((job, index) => {
        job.checked = previous[index].checked;
        job.checkedAt = previous[index].checkedAt;
      });
      if (previousFlags.rtiAt || previousFlags.completedAt) {
        ticket.rtiAt = previousFlags.rtiAt;
        ticket.completedAt = previousFlags.completedAt;
        try {
          await state.api.patchTicket(ticket.id, previousFlags);
        } catch (restoreError) {
          setError(restoreError.message || "Could not restore the ticket.");
        }
      }
      paintTicket(ticket);
      setStatus("");
      setError(error.message || "Could not save the checks.");
    } finally {
      state.saving = false;
    }
  }

  function stopToggle(event) {
    event.stopPropagation();
  }

  function fluidAmountText(fluid) {
    return [fluid && fluid.qty, fluid && fluid.unit].filter(Boolean).join(" ");
  }

  function appendFluidRow(list, fluid, onChange) {
    const name = el("input", {
      class: "fluid-name",
      type: "text",
      value: (fluid && fluid.name) || "",
      maxlength: "80",
      "aria-label": "Fluid",
      autocomplete: "off"
    });
    const amount = el("input", {
      class: "fluid-amount",
      type: "text",
      value: fluidAmountText(fluid),
      maxlength: "20",
      placeholder: "5 qt",
      "aria-label": "Amount",
      autocomplete: "off"
    });
    const remove = el("button", { type: "button", class: "button-small", text: "Remove" });
    const row = el("div", { class: "fluid-row" }, [name, amount, remove]);
    remove.addEventListener("click", (event) => {
      stopToggle(event);
      row.remove();
      if (onChange) onChange();
    });
    [name, amount, remove].forEach((node) => {
      node.addEventListener("click", stopToggle);
      node.addEventListener("mousedown", stopToggle);
    });
    list.append(row);
  }

  function readFluidEditor(root) {
    const fluids = [];
    if (!root) return fluids;
    root.querySelectorAll(".fluid-row").forEach((row) => {
      const name = Logic.cleanText(row.querySelector(".fluid-name").value);
      const amount = Logic.parseFluidAmount(row.querySelector(".fluid-amount").value);
      if (!name || !amount) return;
      fluids.push({ name: name, qty: amount.qty, unit: amount.unit });
    });
    return Logic.cleanFluids(fluids);
  }

  function fluidEditor(fluids, options) {
    const list = el("div", { class: "fluid-list" });
    const note = el("p", { class: "fluid-empty", text: "No fluids saved" });
    function syncNote() {
      if (!options || !options.emptyNote) {
        note.hidden = true;
        note.setAttribute("hidden", "");
        return;
      }
      const empty = list.children.length === 0;
      note.hidden = !empty;
      if (empty) note.removeAttribute("hidden");
      else note.setAttribute("hidden", "");
    }
    (fluids || []).forEach((fluid) => appendFluidRow(list, fluid, syncNote));
    const add = el("button", { type: "button", class: "button-small", text: "+ Add fluid" });
    add.addEventListener("click", (event) => {
      stopToggle(event);
      appendFluidRow(list, null, syncNote);
      syncNote();
      const field = list.querySelector(".fluid-row:last-child .fluid-name");
      if (field) field.focus();
    });
    syncNote();
    return el("div", { class: "fluid-editor" }, [note, list, add]);
  }

  function fluidsPanel(ticket, job, open) {
    const editor = fluidEditor(job.fluids || [], { emptyNote: true });
    const save = el("button", { type: "button", class: "button-small", text: "Save fluids" });
    save.addEventListener("click", async (event) => {
      stopToggle(event);
      if (state.saving) return;
      const next = readFluidEditor(editor);
      state.saving = true;
      try {
        await saveJobPatch(ticket, job, { fluids: next }, () => {
          job.fluids = next;
        });
        state.saving = false;
        render();
      } catch (error) {
        state.saving = false;
      }
    });
    editor.append(save);
    const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chevron.setAttribute("class", "fluids-chevron");
    chevron.setAttribute("viewBox", "0 0 20 20");
    chevron.setAttribute("aria-hidden", "true");
    const mark = document.createElementNS("http://www.w3.org/2000/svg", "path");
    mark.setAttribute("d", "M5 7.5 10 12.5 15 7.5");
    mark.setAttribute("fill", "none");
    mark.setAttribute("stroke", "currentColor");
    mark.setAttribute("stroke-width", "2.4");
    mark.setAttribute("stroke-linecap", "round");
    mark.setAttribute("stroke-linejoin", "round");
    chevron.append(mark);
    const details = el("details", { class: "fluids", open: open }, [
      el("summary", {}, [
        el("span", { class: "fluids-label", text: "Fluids" }),
        chevron
      ]),
      editor
    ]);
    details.addEventListener("click", stopToggle);
    return details;
  }

  function fluidsDisclosure(ticket, job) {
    const fluids = job.fluids || [];
    if (!fluids.length && !Logic.isFluidService(job.name)) {
      const link = el("button", { type: "button", class: "fluids-link", text: "+ Fluids" });
      link.addEventListener("click", (event) => {
        stopToggle(event);
        link.replaceWith(fluidsPanel(ticket, job, true));
      });
      return link;
    }
    return fluidsPanel(ticket, job, false);
  }

  function alignmentButton(ticket, job) {
    const action = Logic.alignmentAction(job);
    if (!action) return null;
    return el("button", {
      type: "button",
      class: "button-small sold-alignment",
      text: action === "sell" ? "Sold alignment" : "Undo sold",
      onclick: async (event) => {
        stopToggle(event);
        if (state.saving) return;
        const next = Logic.soldAlignmentPatch(job);
        if (!next) return;
        state.saving = true;
        try {
          await saveJobPatch(ticket, job, {
            name: next.name,
            hours: Logic.formatHours(next.tenths)
          }, () => {
            job.name = next.name;
            job.tenths = next.tenths;
          });
          state.saving = false;
          render();
        } catch (error) {
          state.saving = false;
        }
      }
    });
  }

  async function saveJobPatch(ticket, job, patch, apply, rollback) {
    const previous = { name: job.name, tenths: job.tenths, fluids: (job.fluids || []).slice() };
    apply();
    noteLocalEdit();
    paintTotals(ticket);
    paintTicket(ticket);
    setStatus("Saving…");
    try {
      await state.api.updateJob(job.id, patch);
      setStatus("Saved");
      setError("");
    } catch (error) {
      job.name = previous.name;
      job.tenths = previous.tenths;
      job.fluids = previous.fluids;
      if (rollback) rollback();
      paintTotals(ticket);
      paintTicket(ticket);
      setStatus("");
      setError(error.message || "Could not save the job.");
      throw error;
    }
  }

  function beginHoursEdit(ticket, job, button) {
    const input = el("input", {
      class: "hours-editor",
      type: "text",
      inputmode: "decimal",
      value: Logic.formatHours(job.tenths),
      "aria-label": "Hours for " + job.name
    });
    button.replaceWith(input);
    input.focus();
    input.select();
    let closed = false;
    function restore() {
      const next = hoursButton(ticket, job);
      input.replaceWith(next);
    }
    async function commit() {
      if (closed) return;
      const raw = input.value;
      if (raw.trim().replace(",", ".") === Logic.formatHours(job.tenths)) {
        closed = true;
        restore();
        return;
      }
      let tenths;
      try {
        tenths = Logic.parseLaborHours(raw);
      } catch (error) {
        setError(error.message);
        return;
      }
      closed = true;
      try {
        await saveJobPatch(ticket, job, { hours: Logic.formatHours(tenths) }, () => {
          job.tenths = tenths;
        });
        const source = scanSource(job);
        if (source.article && source.sourceTenths != null && tenths !== source.sourceTenths) {
          rememberNameRule({
            headerKey: source.header ? Logic.headerKey(source.header) : "",
            articleNumber: source.article,
            name: job.name
          });
        }
        clearReadJob(ticket, job);
        restore();
      } catch (error) {
        closed = false;
        input.focus();
      }
    }
    input.addEventListener("keydown", (event) => {
      stopToggle(event);
      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      }
      if (event.key === "Escape") {
        closed = true;
        setError("");
        restore();
      }
    });
    input.addEventListener("click", stopToggle);
    input.addEventListener("mousedown", stopToggle);
    input.addEventListener("blur", () => commit());
  }

  function hoursButton(ticket, job) {
    const button = el("button", {
      type: "button",
      class: job.uncertainHours ? "hours-button is-uncertain" : "hours-button",
      text: Logic.formatHours(job.tenths) + " hrs",
      "aria-label": "Edit hours for " + job.name
    });
    button.addEventListener("click", (event) => {
      stopToggle(event);
      beginHoursEdit(ticket, job, button);
    });
    button.addEventListener("mousedown", stopToggle);
    return button;
  }

  function nameEditorAttributes(placeholder) {
    // A made-up name and autocomplete off keep iOS from offering contact autofill.
    return {
      type: "text",
      name: "wol-job-title",
      autocomplete: "off",
      autocorrect: "off",
      autocapitalize: "words",
      spellcheck: "false",
      enterkeyhint: "done",
      placeholder: placeholder || null
    };
  }

  function beginNameEdit(ticket, job, row) {
    const open = row.querySelector(".name-edit-panel");
    if (open) {
      const field = open.querySelector(".name-editor");
      if (field) field.focus();
      return;
    }
    const input = el("input", Object.assign({
      class: "name-editor",
      maxlength: "160",
      value: job.name,
      "aria-label": "Job name"
    }, nameEditorAttributes("")));
    const save = el("button", { type: "submit", class: "button-primary name-edit-save", text: "Save" });
    const cancel = el("button", { type: "button", class: "button-small name-edit-cancel", text: "Cancel" });
    const panel = el("form", {
      class: "name-edit-panel",
      novalidate: true,
      "aria-label": "Edit job name"
    }, [
      el("p", { class: "name-edit-label", text: "Edit name" }),
      input,
      el("div", { class: "name-edit-actions" }, [save, cancel])
    ]);
    const check = row.querySelector(".job-check");
    if (check) check.insertAdjacentElement("afterend", panel);
    else row.prepend(panel);
    row.classList.add("is-editing-name");
    let closed = false;
    function close() {
      closed = true;
      row.classList.remove("is-editing-name");
      panel.remove();
    }
    function selectAll() {
      input.focus({ preventScroll: false });
      try {
        input.setSelectionRange(0, input.value.length);
      } catch (error) {
        input.select();
      }
    }
    selectAll();
    // iOS can drop the selection when the keyboard opens; set it again shortly after.
    setTimeout(() => {
      if (!closed && document.activeElement === input) {
        try { input.setSelectionRange(0, input.value.length); } catch (error) { /* ignore */ }
      }
    }, 60);
    async function commit() {
      if (closed) return;
      const name = Logic.cleanText(input.value);
      if (!name) {
        setError("Enter a job name.");
        selectAll();
        return;
      }
      if (name === job.name) {
        setError("");
        close();
        return;
      }
      closed = true;
      save.disabled = true;
      try {
        await saveJobPatch(ticket, job, { name }, () => {
          job.name = name;
        });
        const source = scanSource(job);
        if (source.header) {
          rememberNameRule({
            headerKey: Logic.headerKey(source.header),
            articleNumber: "",
            name: name
          });
        }
        clearReadJob(ticket, job);
        const span = row.querySelector(".job-name");
        if (span) span.textContent = job.name;
        close();
      } catch (error) {
        closed = false;
        save.disabled = false;
        selectAll();
      }
    }
    panel.addEventListener("submit", (event) => {
      event.preventDefault();
      stopToggle(event);
      commit();
    });
    input.addEventListener("keydown", (event) => {
      stopToggle(event);
      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      }
      if (event.key === "Escape") {
        setError("");
        close();
      }
    });
    cancel.addEventListener("click", (event) => {
      stopToggle(event);
      setError("");
      close();
    });
    panel.addEventListener("click", stopToggle);
    panel.addEventListener("mousedown", stopToggle);
    // No save on blur: tapping Cancel or anywhere else must not save by accident.
  }

  async function deleteTicket(ticket) {
    if (state.saving) return;
    const yes = await askConfirm("Delete this ticket and its jobs?");
    if (!yes) return;
    state.saving = true;
    noteLocalEdit();
    setStatus("Saving…");
    try {
      await state.api.deleteTicket(ticket.id);
      state.tickets = state.tickets.filter((item) => item.id !== ticket.id);
      state.saving = false;
      setStatus("Deleted");
      setError("");
      if (location.hash) location.hash = "";
      else render();
    } catch (error) {
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not delete the ticket.");
      render();
    }
  }

  async function removeJob(ticket, job) {
    if (state.saving) return;
    if (!window.confirm("Delete this job?")) return;
    const finishing = Logic.ticketList(ticket) === "open" && ticket.jobs.some((item) => item.id !== job.id) && ticket.jobs.every((item) => item.id === job.id || item.checked);
    state.saving = true;
    noteLocalEdit();
    setStatus("Saving…");
    try {
      await state.api.deleteJob(job.id);
      ticket.jobs = ticket.jobs.filter((item) => item.id !== job.id);
      state.saving = false;
      setStatus("Saved");
      if (finishing && allJobsChecked(ticket) && Logic.ticketList(ticket) === "open") {
        await offerFinish(ticket);
      }
      if (currentRoute().name === "ticket") render();
    } catch (error) {
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not delete the job.");
    }
  }

  async function addJobToTicket(ticket, nameInput, hoursInput) {
    if (state.saving) return;
    const name = Logic.cleanText(nameInput.value);
    let tenths;
    try {
      if (!name) throw new Error("Enter a job name.");
      tenths = Logic.parseLaborHours(hoursInput.value);
    } catch (error) {
      setError(error.message);
      return;
    }
    const position = ticket.jobs.reduce((max, job) => Math.max(max, job.position || 0), -1) + 1;
    if (ticket.rtiAt || ticket.completedAt) {
      const cleared = await undoPayState(ticket);
      if (!cleared) return;
    }
    state.saving = true;
    noteLocalEdit();
    setStatus("Saving…");
    try {
      const created = await state.api.addJob(ticket.id, { name, tenths, position });
      ticket.jobs.push(created);
      state.saving = false;
      setStatus("Saved");
      setError("");
      render();
    } catch (error) {
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not add the job.");
    }
  }

  function rtiLine(ticket) {
    try {
      const day = Logic.chicagoDate(new Date(ticket.rtiAt));
      return "RTI · " + Logic.formatShortDate(day);
    } catch (error) {
      return "RTI";
    }
  }

  function flagButton(label, className, ticket, build) {
    return el("button", {
      type: "button",
      class: className,
      text: label,
      onclick: async () => {
        if (state.saving) return;
        state.saving = true;
        const fields = typeof build === "function" ? build() : build;
        const ok = await persistFlags(ticket, fields);
        state.saving = false;
        if (ok && fields && fields.completedAt && !fields.pausedAt && !fields.rtiAt) goHome();
        else if (ok) render();
      }
    });
  }

  function statusButtons(ticket) {
    const now = () => new Date().toISOString();
    const list = Logic.ticketList(ticket);
    const buttons = [];
    if (list === "open" && allJobsChecked(ticket)) {
      buttons.push(flagButton("Complete", "button-primary", ticket, () => ({ completedAt: now() })));
      buttons.push(flagButton("Waiting for pickup", "button-small", ticket, () => ({ pausedAt: now() })));
    }
    if (list === "waiting") {
      buttons.push(flagButton("Picked up", "button-primary", ticket, () => ({ completedAt: now() })));
      buttons.push(flagButton("RTI", "button-small", ticket, () => ({ rtiAt: now() })));
      buttons.push(flagButton("Resume", "button-small", ticket, { pausedAt: null }));
    }
    if (list === "rti") {
      buttons.push(flagButton("Undo RTI", "button-small", ticket, { rtiAt: null }));
      if (!ticket.completedAt) {
        buttons.push(flagButton("Picked up", "button-small", ticket, () => ({ completedAt: now() })));
      }
    }
    if (list === "completed") {
      buttons.push(markRtiControl(ticket));
      buttons.push(flagButton("Reopen", "button-small", ticket, { completedAt: null }));
    }
    return buttons;
  }

  function markRtiControl(ticket) {
    const wrap = el("div", { class: "completed-edit" });
    const open = el("button", { type: "button", class: "button-small", text: "Mark RTI" });
    open.addEventListener("click", () => {
      const today = Logic.chicagoDate(new Date());
      const input = el("input", {
        type: "date",
        value: today,
        max: today,
        "aria-label": "RTI date"
      });
      const save = el("button", { type: "button", class: "button-primary", text: "Save RTI date" });
      const cancel = el("button", { type: "button", class: "button-small", text: "Cancel" });
      wrap.replaceChildren(el("div", { class: "completed-edit-row" }, [input, save, cancel]));
      cancel.addEventListener("click", () => render());
      save.addEventListener("click", async () => {
        if (state.saving) return;
        const day = input.value;
        if (!Logic.parseCivilDate(day)) {
          setError("Enter the RTI date.");
          return;
        }
        if (Logic.isFutureCivilDate(day)) {
          setError("RTI date can't be in the future.");
          return;
        }
        state.saving = true;
        const ok = await persistFlags(ticket, { rtiAt: Logic.chicagoNoon(day) });
        state.saving = false;
        if (ok) render();
      });
    });
    wrap.append(open);
    return wrap;
  }

  function completedLine(ticket) {
    try {
      const day = Logic.chicagoDate(new Date(ticket.completedAt));
      return "Complete · " + Logic.formatShortDate(day);
    } catch (error) {
      return "Complete";
    }
  }

  function completedDateEditor(ticket) {
    const wrap = el("div", { class: "completed-edit" });
    const open = el("button", {
      type: "button",
      class: "button-small",
      text: "Edit completed date"
    });
    open.addEventListener("click", () => {
      let current = Logic.chicagoDate(new Date());
      try {
        current = Logic.chicagoDate(new Date(ticket.completedAt));
      } catch (error) {
        current = Logic.chicagoDate(new Date());
      }
      const input = el("input", {
        type: "date",
        value: current,
        max: Logic.chicagoDate(new Date()),
        "aria-label": "Completed on"
      });
      const save = el("button", { type: "button", class: "button-primary", text: "Save date" });
      const cancel = el("button", { type: "button", class: "button-small", text: "Cancel" });
      wrap.replaceChildren(el("div", { class: "completed-edit-row" }, [input, save, cancel]));
      cancel.addEventListener("click", () => render());
      save.addEventListener("click", async () => {
        if (state.saving) return;
        const day = input.value;
        if (!Logic.parseCivilDate(day)) {
          setError("Enter the date it was completed.");
          return;
        }
        if (Logic.isFutureCivilDate(day)) {
          setError("Completed date can't be in the future.");
          return;
        }
        const stamp = Logic.chicagoNoon(day);
        const previous = ticket.completedAt;
        const previousChecks = ticket.jobs.map((job) => job.checkedAt || null);
        state.saving = true;
        noteLocalEdit();
        ticket.completedAt = stamp;
        ticket.jobs.forEach((job) => {
          if (job.checked) job.checkedAt = stamp;
        });
        setStatus("Saving…");
        try {
          await state.api.setCompletedOn(ticket.id, stamp);
          state.saving = false;
          setStatus("Saved");
          setError("");
          render();
        } catch (error) {
          ticket.completedAt = previous;
          ticket.jobs.forEach((job, index) => {
            job.checkedAt = previousChecks[index];
          });
          state.saving = false;
          setStatus("");
          setError(error.message || "Could not update the date.");
        }
      });
    });
    wrap.append(open);
    return wrap;
  }

  function dragHandle() {
    const button = el("button", {
      type: "button",
      class: "drag-handle",
      "aria-label": "Drag to reorder"
    });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 18");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    [3, 8, 13].forEach((y) => {
      const line = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      line.setAttribute("x", "4");
      line.setAttribute("y", String(y));
      line.setAttribute("width", "16");
      line.setAttribute("height", "2.2");
      line.setAttribute("rx", "1.1");
      svg.append(line);
    });
    button.append(svg);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      stopToggle(event);
    });
    button.addEventListener("touchstart", (event) => {
      if (event.cancelable) event.preventDefault();
    }, { passive: false });
    button.addEventListener("contextmenu", (event) => event.preventDefault());
    return button;
  }

  function enableJobDrag(list, selector, onDrop) {
    const HOLD_MS = 500;
    const SLOP_PX = 10;
    list.addEventListener("pointerdown", (event) => {
      const handle = event.target.closest ? event.target.closest(".drag-handle") : null;
      if (!handle || !list.contains(handle) || dragSession) return;
      if (event.button != null && event.button !== 0) return;
      const row = handle.closest(selector);
      if (!row || state.saving) return;
      event.preventDefault();
      const pointerId = event.pointerId;
      try { handle.setPointerCapture(pointerId); } catch (error) { /* pointer capture is optional */ }
      const startX = event.clientX;
      const startY = event.clientY;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let phase = "hold";
      let pointerY = startY;
      let slot = 0;
      let rows = [];
      let boxes = [];
      let origin = -1;
      let scrollNode = null;
      let startScroll = 0;
      let frame = 0;
      let holdTimer = 0;
      let gap = 0;
      const session = {
        tracking: false,
        finish(commit) { end(Boolean(commit) && phase === "track"); }
      };
      dragSession = session;
      row.classList.add("is-holding");
      handle.classList.add("is-holding");
      document.documentElement.classList.add("is-reordering");

      function scrollNow() {
        return scrollNode ? scrollNode.scrollTop : window.scrollY;
      }

      function order() {
        const next = rows.map((_, index) => index);
        next.splice(origin, 1);
        next.splice(slot, 0, origin);
        return next;
      }

      function headerBottom() {
        const parsed = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-height"));
        return Number.isFinite(parsed) ? parsed : 48;
      }

      function paint() {
        if (!rows.length || origin < 0) return;
        const scrollDelta = scrollNow() - startScroll;
        const shift = (pointerY - startY) + scrollDelta;
        const centers = boxes.map((box, index) => {
          if (index === origin) return box.top + box.height / 2 + (pointerY - startY);
          return box.top - scrollDelta + box.height / 2;
        });
        const nextSlot = Logic.dropSlot(centers, origin, centers[origin]);
        if (nextSlot !== slot) {
          slot = nextSlot;
          if (navigator.vibrate) {
            try { navigator.vibrate(10); } catch (error) { /* haptics are optional */ }
          }
        }
        const sequence = order();
        const tops = new Map();
        let y = boxes[0].top;
        sequence.forEach((index) => {
          tops.set(index, y);
          y += boxes[index].height + gap;
        });
        const lift = reduced ? "" : " scale(0.92)";
        rows.forEach((item, index) => {
          if (item === row) {
            item.style.transform = "translate3d(0," + shift + "px,0)" + lift;
            return;
          }
          const delta = tops.get(index) - boxes[index].top;
          item.style.transform = delta ? "translate3d(0," + delta + "px,0)" : "";
        });
      }

      function tick() {
        if (phase !== "track") return;
        const velocity = Logic.scrollVelocity(pointerY, headerBottom() + 56, window.innerHeight - 56);
        if (velocity) {
          if (scrollNode) scrollNode.scrollTop += velocity;
          else window.scrollBy(0, velocity);
        }
        paint();
        frame = requestAnimationFrame(tick);
      }

      function cleanupMotion() {
        list.classList.remove("is-sorting");
        row.classList.remove("is-holding", "is-lifted");
        handle.classList.remove("is-holding", "is-dragging");
        document.documentElement.classList.remove("is-reordering");
        rows.forEach((item) => {
          item.style.transform = "";
          item.style.transition = "";
        });
      }

      function detach() {
        clearTimeout(holdTimer);
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        handle.removeEventListener("lostpointercapture", onLost);
        try {
          if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        } catch (error) { /* capture is already gone */ }
        if (dragSession === session) dragSession = null;
      }

      function settle() {
        const first = row.getBoundingClientRect();
        cleanupMotion();
        order().forEach((index) => list.append(rows[index]));
        if (slot === origin || typeof onDrop !== "function") return;
        const last = row.getBoundingClientRect();
        const dy = first.top - last.top;
        if (reduced || Math.abs(dy) < 1) {
          onDrop();
          return;
        }
        row.style.transition = "none";
        row.style.transform = "translate3d(0," + dy + "px,0)";
        row.getBoundingClientRect();
        row.style.transition = "transform 150ms ease";
        row.style.transform = "";
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          row.style.transition = "";
          onDrop();
        };
        row.addEventListener("transitionend", done, { once: true });
        setTimeout(done, 220);
      }

      function end(commit) {
        if (phase === "done") return;
        const wasTracking = phase === "track";
        phase = "done";
        session.tracking = false;
        detach();
        if (wasTracking && commit) settle();
        else cleanupMotion();
      }

      function onMove(ev) {
        if (phase === "done" || ev.pointerId !== pointerId) return;
        if (ev.cancelable) ev.preventDefault();
        if (phase === "hold") {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > SLOP_PX) end(false);
          return;
        }
        pointerY = ev.clientY;
      }

      function onUp(ev) {
        if (phase === "done" || ev.pointerId !== pointerId) return;
        end(phase === "track");
      }

      function onCancel(ev) {
        if (phase === "done" || (ev && ev.pointerId != null && ev.pointerId !== pointerId)) return;
        end(phase === "track");
      }

      function onLost(ev) {
        if (phase === "done" || (ev && ev.pointerId != null && ev.pointerId !== pointerId)) return;
        end(phase === "track");
      }

      function findScrollParent(node) {
        let current = node.parentElement;
        while (current && current !== document.documentElement) {
          const style = getComputedStyle(current);
          const overflow = style.overflowY;
          if ((overflow === "auto" || overflow === "scroll" || overflow === "overlay") && current.scrollHeight > current.clientHeight + 4) {
            return current;
          }
          current = current.parentElement;
        }
        return null;
      }

      function beginTrack() {
        if (phase !== "hold") return;
        phase = "track";
        session.tracking = true;
        row.classList.remove("is-holding");
        handle.classList.remove("is-holding");
        row.classList.add("is-lifted");
        handle.classList.add("is-dragging");
        list.classList.add("is-sorting");
        if (navigator.vibrate) {
          try { navigator.vibrate(18); } catch (error) { /* haptics are optional */ }
        }
        rows = [...list.querySelectorAll(selector)].filter((item) => item.isConnected);
        origin = rows.indexOf(row);
        if (origin < 0 || rows.length < 2) {
          end(false);
          return;
        }
        boxes = rows.map((item) => item.getBoundingClientRect());
        gap = boxes.length > 1 ? Math.max(0, boxes[1].top - (boxes[0].top + boxes[0].height)) : 0;
        scrollNode = findScrollParent(list);
        startScroll = scrollNow();
        slot = origin;
        rows.forEach((item) => {
          item.style.transition = item === row || reduced ? "none" : "transform 150ms ease";
        });
        frame = requestAnimationFrame(tick);
      }

      holdTimer = setTimeout(beginTrack, HOLD_MS);
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      handle.addEventListener("lostpointercapture", onLost);
    });
  }

  async function saveJobOrder(ticket, list) {
    const orderedIds = [...list.querySelectorAll(".job")].map((row) => row.getAttribute("data-job-id"));
    const previous = ticket.jobs.map((job) => ({ id: job.id, position: job.position }));
    if (orderedIds.join("|") === previous.map((job) => job.id).join("|")) return;
    const snapshot = ticket.jobs.slice();
    const byId = new Map(ticket.jobs.map((job) => [job.id, job]));
    ticket.jobs = orderedIds.map((id) => byId.get(id)).filter(Boolean);
    reorderDepth += 1;
    noteLocalEdit();
    state.saving = true;
    setStatus("Saving…");
    try {
      await state.api.reorderJobs(previous, orderedIds);
      ticket.jobs.forEach((job, index) => {
        job.position = index;
      });
      state.saving = false;
      setStatus("Saved");
      setError("");
    } catch (error) {
      ticket.jobs = snapshot;
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not save the order.");
      render();
    } finally {
      reorderDepth -= 1;
      noteLocalEdit();
    }
  }

  function vehicleTitle(ticket) {
    const title = el("button", {
      type: "button",
      class: "vehicle-title" + (ticket.vehicleUncertain ? " is-uncertain" : ""),
      text: ticket.vehicle,
      "aria-label": "Edit vehicle"
    });
    title.addEventListener("click", () => beginVehicleEdit(ticket, title));
    const block = el("div", { class: "vehicle-block" }, [title]);
    if (ticket.vehicleUncertain) {
      block.append(el("p", { class: "uncertain-note", text: "Check vehicle" }));
    }
    return block;
  }

  function beginVehicleEdit(ticket, title) {
    const input = el("input", {
      class: "vehicle-editor",
      type: "text",
      name: "wol-vehicle",
      maxlength: "120",
      value: ticket.vehicle,
      autocomplete: "off",
      autocorrect: "off",
      spellcheck: "false",
      "aria-label": "Vehicle"
    });
    title.replaceWith(input);
    input.focus();
    input.select();
    let closed = false;
    function restore() {
      const next = vehicleTitle(ticket);
      const parent = input.parentElement;
      if (parent && parent.classList.contains("vehicle-block")) parent.replaceWith(next);
      else input.replaceWith(next);
    }
    async function commit() {
      if (closed) return;
      const vehicle = Logic.cleanText(input.value);
      if (!vehicle) {
        setError("Enter a vehicle.");
        return;
      }
      if (vehicle === ticket.vehicle) {
        closed = true;
        uncertainMarks.vehicles.delete(ticket.id);
        ticket.vehicleUncertain = false;
        restore();
        return;
      }
      closed = true;
      const previous = ticket.vehicle;
      ticket.vehicle = vehicle;
      ticket.vehicleUncertain = false;
      uncertainMarks.vehicles.delete(ticket.id);
      noteLocalEdit();
      setStatus("Saving…");
      try {
        await state.api.patchTicket(ticket.id, { vehicle: vehicle });
        setStatus("Saved");
        setError("");
        render();
      } catch (error) {
        ticket.vehicle = previous;
        setStatus("");
        setError(error.message || "Could not save the vehicle.");
        render();
      }
    }
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commit();
      }
      if (event.key === "Escape") {
        closed = true;
        setError("");
        restore();
      }
    });
    input.addEventListener("blur", () => commit());
  }

  function ticketBlocks(id) {
    const ticket = state.tickets.find((item) => item.id === id);
    if (!ticket) {
      return [
        el("h1", { text: "Ticket not found" }),
        el("p", { text: "No ticket matches this link." }),
        el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })])
      ];
    }
    const total = Logic.ticketTenths(ticket);
    const done = Logic.doneTenths(ticket);
    const rows = Logic.checklistOrder(ticket.jobs).map((job) => {
      const box = el("input", { type: "checkbox", checked: job.checked });
      const uncertain = Boolean(job.uncertainHours);
      const row = el("div", {
        class: (job.checked ? "job is-checked" : "job") + (uncertain ? " is-uncertain" : ""),
        "data-job-id": job.id
      }, [
        el("label", { class: "job-check" }, [
          box,
          el("span", { class: "job-name", text: job.name }),
          jobTimeNode(ticket, job)
        ]),
        hoursButton(ticket, job),
        dragHandle(),
        fluidsDisclosure(ticket, job),
        el("div", { class: "job-tools" }, [
          alignmentButton(ticket, job),
          el("button", {
            type: "button",
            class: "button-small",
            text: "Edit name",
            onclick: (event) => {
              stopToggle(event);
              beginNameEdit(ticket, job, row);
            }
          }),
          el("button", {
            type: "button",
            class: "button-small",
            text: "Delete",
            onclick: (event) => {
              stopToggle(event);
              removeJob(ticket, job);
            }
          }),
          uncertain ? el("button", {
            type: "button",
            class: "button-small",
            text: "OK",
            onclick: (event) => {
              stopToggle(event);
              clearReadJob(ticket, job);
              render();
            }
          }) : null
        ])
      ]);
      box.addEventListener("change", () => {
        if (box.checked === job.checked) return;
        if (!box.checked && job.checked) {
          box.checked = true;
          confirmUncheck(ticket, job, row);
          return;
        }
        saveCheck(ticket, job, box.checked, row);
      });
      return row;
    });
    const jobList = el("div", { class: "job-list" }, rows);
    enableJobDrag(jobList, ".job", () => saveJobOrder(ticket, jobList));
    const newName = el("input", Object.assign({
      class: "job-name-input",
      maxlength: "160",
      "aria-label": "New job name"
    }, nameEditorAttributes("Job name")));
    const newHours = el("input", {
      class: "job-hours-input",
      type: "text",
      inputmode: "decimal",
      placeholder: "0.0",
      "aria-label": "New job hours"
    });
    const addChevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    addChevron.setAttribute("class", "add-job-chevron");
    addChevron.setAttribute("viewBox", "0 0 20 20");
    addChevron.setAttribute("aria-hidden", "true");
    const addMark = document.createElementNS("http://www.w3.org/2000/svg", "path");
    addMark.setAttribute("d", "M5 7.5 10 12.5 15 7.5");
    addMark.setAttribute("fill", "none");
    addMark.setAttribute("stroke", "currentColor");
    addMark.setAttribute("stroke-width", "2.4");
    addMark.setAttribute("stroke-linecap", "round");
    addMark.setAttribute("stroke-linejoin", "round");
    addChevron.append(addMark);
    const addJobForm = el("form", { id: "add-job-form", class: "add-job" }, [
      el("details", { class: "add-job-disclosure" }, [
        el("summary", {}, [
          el("span", { class: "add-job-label", text: "Add job" }),
          addChevron
        ]),
        el("div", { class: "add-job-fields" }, [
          newName,
          newHours,
          el("button", { class: "button-primary", type: "submit", text: "Add job" }),
          el("button", {
            type: "button",
            class: "text-button add-photo-link",
            text: "Add page",
            onclick: (event) => {
              event.preventDefault();
              openPhotoChoices(ticket);
            }
          })
        ])
      ])
    ]);
    addJobForm.addEventListener("submit", (event) => {
      event.preventDefault();
      addJobToTicket(ticket, newName, newHours);
    });
    const percent = total > 0 ? (done / total) * 100 : 0;
    const fill = el("div", { class: "summary-fill", "data-fill": "true" });
    fill.style.width = percent + "%";
    const summary = el("div", {
      class: "ticket-summary",
      role: "status",
      "aria-label": Logic.statusLabel(ticket) + ". Total " + Logic.formatHours(total) + " hours. Done " + Logic.formatHours(done) + ". Left " + Logic.formatHours(total - done) + "."
    }, [
      el("p", { class: "status-badge", text: Logic.statusLabel(ticket) }),
      el("div", { class: "summary-figures" }, [
        el("div", {}, [
          el("span", { class: "summary-num", "data-total": "true", text: Logic.formatHours(total) }),
          el("span", { class: "summary-label", text: "Total hrs" })
        ]),
        el("div", {}, [
          el("span", { class: "summary-num", "data-done": "true", text: Logic.formatHours(done) }),
          el("span", { class: "summary-label", text: "Done" })
        ]),
        el("div", {}, [
          el("span", { class: "summary-num", "data-left": "true", text: Logic.formatHours(total - done) }),
          el("span", { class: "summary-label", text: "Left" })
        ])
      ]),
      el("div", { class: "summary-track" }, [fill])
    ]);
    const flags = readFlags(ticket.id);
    const banners = (flags.banners || []).map((text) => el("div", { class: "read-banner" }, [
      el("p", { text: text }),
      el("button", {
        type: "button",
        class: "button-small",
        text: "OK",
        onclick: () => {
          clearReadBanners(ticket);
          render();
        }
      })
    ]));
    return [
      el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })]),
      vehicleTitle(ticket),
      ...banners,
      el("p", { class: "ticket-date" }, [dateTap(ticket)]),
      summary,
      ticket.checkHours ? el("p", { class: "uncertain-note", text: "Check the hours" }) : null,
      el("p", { class: "progress", "data-progress": "true", text: Logic.progressLabel(ticket) }),
      ticket.completedAt ? el("p", { class: "progress", text: completedLine(ticket) }) : null,
      ticket.rtiAt ? el("p", { class: "progress", text: rtiLine(ticket) }) : null,
      Logic.ticketList(ticket) === "completed" ? completedDateEditor(ticket) : null,
      el("p", { class: "ticket-id", text: "#" + ticket.id }),
      jobList,
      el("div", { class: "ticket-actions" }, [
        ...statusButtons(ticket),
        el("button", {
          type: "button",
          class: "button-small add-page-button",
          text: "Add page",
          onclick: () => openPhotoChoices(ticket)
        }),
        el("button", {
          type: "button",
          class: "button-small",
          text: "Uncheck all",
          onclick: () => uncheckAll(ticket)
        }),
        el("button", {
          type: "button",
          class: "button-small",
          text: "Delete ticket",
          onclick: () => deleteTicket(ticket)
        })
      ]),
      addJobForm
    ];
  }

  function drawTicket(id) {
    const ticket = state.tickets.find((item) => item.id === id);
    document.title = ticket ? ticket.vehicle + " · Work orders" : "Ticket not found · Work orders";
    return shell(ticketBlocks(id));
  }

  function hoursInputValue(value) {
    return String(value || "").trim().replace(",", ".");
  }

  function linesFromOcr(data) {
    const lines = [];
    const blocks = (data && data.blocks) || [];
    blocks.forEach((block) => {
      ((block && block.paragraphs) || []).forEach((paragraph) => {
        ((paragraph && paragraph.lines) || []).forEach((line) => {
          const words = (line && line.words) || [];
          if (!words.length && !(line && line.text)) return;
          let min = 100;
          let boldCount = 0;
          let counted = 0;
          words.forEach((word) => {
            const confidence = Number(word && word.confidence);
            if (Number.isFinite(confidence)) {
              min = Math.min(min, confidence);
              counted += 1;
            }
            if (word && (word.is_bold || word.isBold)) boldCount += 1;
          });
          lines.push({
            text: (line && line.text) || words.map((word) => word.text).filter(Boolean).join(" "),
            bold: words.length > 0 && boldCount / words.length >= 0.6,
            confidence: counted ? min : null
          });
        });
      });
    });
    return lines;
  }

  function tokensFromOcr(data) {
    const tokens = [];
    const blocks = (data && data.blocks) || [];
    blocks.forEach((block) => {
      ((block && block.paragraphs) || []).forEach((paragraph) => {
        ((paragraph && paragraph.lines) || []).forEach((line) => {
          ((line && line.words) || []).forEach((word) => {
            tokens.push({ text: word.text, confidence: word.confidence });
          });
        });
      });
    });
    return tokens;
  }

  function thresholdCanvas(canvas) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    const gray = new Uint8Array(pixels.length / 4);
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      const value = (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) | 0;
      gray[p] = value;
      hist[value] += 1;
    }
    let sum = 0;
    for (let i = 0; i < 256; i += 1) sum += i * hist[i];
    let sumB = 0;
    let weightB = 0;
    let max = 0;
    let cutoff = 160;
    const total = gray.length;
    for (let tone = 0; tone < 256; tone += 1) {
      weightB += hist[tone];
      if (!weightB) continue;
      const weightF = total - weightB;
      if (!weightF) break;
      sumB += tone * hist[tone];
      const meanB = sumB / weightB;
      const meanF = (sum - sumB) / weightF;
      const between = weightB * weightF * (meanB - meanF) * (meanB - meanF);
      if (between > max) {
        max = between;
        cutoff = tone;
      }
    }
    for (let i = 0, p = 0; i < pixels.length; i += 4, p += 1) {
      const value = gray[p] > cutoff ? 255 : 0;
      pixels[i] = value;
      pixels[i + 1] = value;
      pixels[i + 2] = value;
      pixels[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }

  function rotateCanvas(source, degrees) {
    if (!degrees) return source;
    const rad = degrees * Math.PI / 180;
    const width = source.width;
    const height = source.height;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(width * cos + height * sin));
    canvas.height = Math.max(1, Math.ceil(width * sin + height * cos));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return source;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(rad);
    context.drawImage(source, -width / 2, -height / 2);
    return canvas;
  }

  function deskewAngle(canvas) {
    const sampleWidth = 420;
    const sampleHeight = Math.max(1, Math.round(canvas.height * (sampleWidth / canvas.width)));
    const sample = document.createElement("canvas");
    sample.width = sampleWidth;
    sample.height = sampleHeight;
    const context = sample.getContext("2d", { willReadFrequently: true });
    if (!context) return 0;
    context.drawImage(canvas, 0, 0, sampleWidth, sampleHeight);
    const pixels = context.getImageData(0, 0, sampleWidth, sampleHeight).data;
    function score(angle) {
      const rad = angle * Math.PI / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const bins = new Float64Array(sampleHeight);
      for (let y = 0; y < sampleHeight; y += 2) {
        for (let x = 0; x < sampleWidth; x += 2) {
          const index = (y * sampleWidth + x) * 4;
          const tone = pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114;
          if (tone > 170) continue;
          const row = Math.round((x - sampleWidth / 2) * sin + (y - sampleHeight / 2) * cos + sampleHeight / 2);
          if (row >= 0 && row < sampleHeight) bins[row] += 1;
        }
      }
      let mean = 0;
      for (let i = 0; i < sampleHeight; i += 1) mean += bins[i];
      mean /= sampleHeight;
      let variance = 0;
      for (let i = 0; i < sampleHeight; i += 1) {
        const delta = bins[i] - mean;
        variance += delta * delta;
      }
      return variance;
    }
    let best = 0;
    let bestScore = score(0);
    for (let angle = -8; angle <= 8; angle += 0.5) {
      const value = score(angle);
      if (value > bestScore) {
        bestScore = value;
        best = angle;
      }
    }
    return best;
  }

  function grayscaleCanvas(canvas) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return canvas;
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const tone = (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) | 0;
      pixels[i] = tone;
      pixels[i + 1] = tone;
      pixels[i + 2] = tone;
      pixels[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function flattenLighting(canvas) {
    const width = canvas.width;
    const height = canvas.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return canvas;
    const image = context.getImageData(0, 0, width, height);
    const smallWidth = 40;
    const smallHeight = Math.max(1, Math.round(height * (smallWidth / width)));
    const small = document.createElement("canvas");
    small.width = smallWidth;
    small.height = smallHeight;
    const smallContext = small.getContext("2d");
    if (!smallContext) return canvas;
    smallContext.drawImage(canvas, 0, 0, smallWidth, smallHeight);
    const backgroundCanvas = document.createElement("canvas");
    backgroundCanvas.width = width;
    backgroundCanvas.height = height;
    const backgroundContext = backgroundCanvas.getContext("2d");
    if (!backgroundContext) return canvas;
    backgroundContext.imageSmoothingEnabled = true;
    backgroundContext.drawImage(small, 0, 0, width, height);
    const background = backgroundContext.getImageData(0, 0, width, height).data;
    const pixels = image.data;
    for (let i = 0; i < pixels.length; i += 4) {
      const tone = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
      const paper = background[i] * 0.299 + background[i + 1] * 0.587 + background[i + 2] * 0.114;
      const value = Math.max(0, Math.min(255, (tone / Math.max(paper, 8)) * 242));
      pixels[i] = value;
      pixels[i + 1] = value;
      pixels[i + 2] = value;
      pixels[i + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function suppressGlare(canvas) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return canvas;
    const width = canvas.width;
    const height = canvas.height;
    const image = context.getImageData(0, 0, width, height);
    const pixels = image.data;
    const grid = 24;
    const cols = Math.max(1, Math.ceil(width / grid));
    const sum = new Float64Array(cols * Math.max(1, Math.ceil(height / grid)));
    const count = new Uint32Array(sum.length);
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const tone = pixels[(y * width + x) * 4];
        const cell = Math.floor(y / grid) * cols + Math.floor(x / grid);
        sum[cell] += tone;
        count[cell] += 1;
      }
    }
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const cell = Math.floor(y / grid) * cols + Math.floor(x / grid);
        const paper = count[cell] ? sum[cell] / count[cell] : pixels[offset];
        let tone = pixels[offset];
        if (tone > 205 && tone > paper + 28) tone = paper;
        pixels[offset] = tone;
        pixels[offset + 1] = tone;
        pixels[offset + 2] = tone;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function cropToPaper(canvas) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return canvas;
    const width = canvas.width;
    const height = canvas.height;
    const image = context.getImageData(0, 0, width, height);
    const pixels = image.data;
    const rowHits = new Uint32Array(height);
    const colHits = new Uint32Array(width);
    const step = 2;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const offset = (y * width + x) * 4;
        const tone = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114;
        if (tone < 175) continue;
        rowHits[y] += 1;
        colHits[x] += 1;
      }
    }
    const rowNeed = Math.max(4, Math.floor((width / step) * 0.35));
    const colNeed = Math.max(4, Math.floor((height / step) * 0.35));
    let top = 0;
    let bottom = height - 1;
    let left = 0;
    let right = width - 1;
    while (top < height && rowHits[top] < rowNeed) top += step;
    while (bottom > top && rowHits[bottom] < rowNeed) bottom -= step;
    while (left < width && colHits[left] < colNeed) left += step;
    while (right > left && colHits[right] < colNeed) right -= step;
    if (right - left < width * 0.4 || bottom - top < height * 0.4) return canvas;
    const cropped = document.createElement("canvas");
    cropped.width = Math.max(1, right - left);
    cropped.height = Math.max(1, bottom - top);
    const croppedContext = cropped.getContext("2d", { alpha: false });
    if (!croppedContext) return canvas;
    croppedContext.drawImage(canvas, left, top, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
    return cropped;
  }

  function prepareReaderCanvas(canvas) {
    grayscaleCanvas(canvas);
    suppressGlare(canvas);
    const angle = deskewAngle(canvas);
    const straight = Math.abs(angle) >= 0.5 ? rotateCanvas(canvas, -angle) : canvas;
    const page = cropToPaper(straight);
    const contrasted = flattenLighting(page);
    thresholdCanvas(contrasted);
    return contrasted;
  }

  async function bitmapForReader(file) {
    const oriented = { imageOrientation: "from-image" };
    try {
      return await createImageBitmap(file, oriented);
    } catch (error) {
      return createImageBitmap(file);
    }
  }

  const PRIVACY_KEY = "work-order-privacy-block";
  let privacySources = [];
  let privacyPreviewUrls = [];
  let privacyLive = null;

  function activePrivacyFit() {
    return privacyLive || loadPrivacyFractions();
  }

  function placePrivacyBox(box, fit) {
    const place = Logic.privacyPlace(fit || {});
    box.style.left = (place.x * 100) + "%";
    box.style.top = (place.y * 100) + "%";
    box.style.width = (place.width * 100) + "%";
    box.style.height = (place.height * 100) + "%";
  }

  function layoutPrivacyImage(image, frame) {
    const naturalW = image.naturalWidth || 0;
    const naturalH = image.naturalHeight || 0;
    if (!naturalW || !naturalH) return;
    const body = frame.closest(".privacy-body") || frame.parentElement;
    const note = frame.parentElement ? frame.parentElement.querySelector(".privacy-note") : null;
    const noteH = note ? note.offsetHeight + 10 : 0;
    const maxW = Math.max(1, body ? body.clientWidth : naturalW);
    const maxH = Math.max(80, (body ? body.clientHeight : naturalH) - noteH);
    const scale = Math.min(maxW / naturalW, maxH / naturalH);
    const cssW = Math.max(1, Math.round(naturalW * scale));
    const cssH = Math.max(1, Math.round(naturalH * scale));
    image.style.width = cssW + "px";
    image.style.height = cssH + "px";
    image.style.maxWidth = "100%";
    image.style.maxHeight = "100%";
    image.style.objectFit = "contain";
    frame.style.width = cssW + "px";
    frame.style.height = cssH + "px";
  }

  function releasePrivacySources() {
    privacySources.forEach((canvas) => {
      if (canvas) canvas.width = 0;
    });
    privacySources = [];
    privacyPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    privacyPreviewUrls = [];
  }

  function loadPrivacyFractions() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(PRIVACY_KEY) || "null");
    } catch (error) {
      saved = null;
    }
    return Logic.privacyFractions(saved);
  }

  function savePrivacyFractions(fractions) {
    const next = Logic.privacyFractions(fractions);
    try {
      localStorage.setItem(PRIVACY_KEY, JSON.stringify({ width: next.width, height: next.height }));
    } catch (error) {
      /* this phone can still use the default block */
    }
    return next;
  }

  function cloneCanvas(source) {
    const copy = document.createElement("canvas");
    copy.width = source.width;
    copy.height = source.height;
    const context = copy.getContext("2d", { alpha: false });
    if (context) context.drawImage(source, 0, 0);
    return copy;
  }

  function paintPrivacyBlock(context, rect) {
    context.fillStyle = "#000";
    context.fillRect(rect.x, rect.y, rect.w, rect.h);
    context.fillStyle = "#fff";
    context.textAlign = "center";
    context.textBaseline = "middle";
    const size = Math.max(18, Math.min(rect.w * 0.11, rect.h * 0.28));
    context.font = "bold " + Math.round(size) + "px sans-serif";
    const centerX = rect.x + rect.w / 2;
    const centerY = rect.y + rect.h / 2;
    const label = "Blocked for privacy";
    if (context.measureText(label).width > rect.w * 0.88) {
      context.fillText("Blocked for", centerX, centerY - size * 0.55);
      context.fillText("privacy", centerX, centerY + size * 0.55);
    } else {
      context.fillText(label, centerX, centerY);
    }
  }

  function blockedPreviewUrl(source, fractions) {
    const copy = cloneCanvas(source);
    const context = copy.getContext("2d", { alpha: false });
    if (context) paintPrivacyBlock(context, Logic.privacyBlock(copy.width, copy.height, fractions));
    return new Promise((resolve) => {
      copy.toBlob((blob) => {
        copy.width = 0;
        copy.height = 0;
        resolve(blob ? URL.createObjectURL(blob) : "");
      }, "image/jpeg", 0.92);
    });
  }

  function wordsFromRecognition(data) {
    const words = [];
    ((data && data.blocks) || []).forEach((block) => {
      ((block && block.paragraphs) || []).forEach((paragraph) => {
        ((paragraph && paragraph.lines) || []).forEach((line) => {
          ((line && line.words) || []).forEach((word) => {
            const box = word && (word.bbox || word);
            words.push({
              text: word.text,
              x0: box.x0,
              y0: box.y0,
              x1: box.x1,
              y1: box.y1
            });
          });
        });
      });
    });
    return words;
  }

  function privacyRulesFromCanvas(canvas) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return [];
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    return Logic.privacyRulesFromPixels(image.data, canvas.width, canvas.height);
  }

  async function detectPrivacyFit(source) {
    const fitted = Logic.ocrImageSize(source.width, source.height, 2000);
    let sample = source;
    let releaseSample = false;
    if (fitted.width !== source.width || fitted.height !== source.height) {
      const smaller = document.createElement("canvas");
      smaller.width = fitted.width;
      smaller.height = fitted.height;
      const sampleContext = smaller.getContext("2d", { alpha: false });
      if (sampleContext) {
        sampleContext.imageSmoothingEnabled = true;
        sampleContext.imageSmoothingQuality = "high";
        sampleContext.drawImage(source, 0, 0, fitted.width, fitted.height);
        sample = smaller;
        releaseSample = true;
      }
    }
    try {
    const rules = privacyRulesFromCanvas(sample);
    let words = [];
    try {
      const mod = await import(TESSERACT_CDN);
      const Tesseract = (mod && typeof mod.createWorker === "function") ? mod : mod.default;
      if (!Tesseract || typeof Tesseract.createWorker !== "function") {
        return Logic.privacyFit(sample.width, sample.height, [], rules, loadPrivacyFractions());
      }
      const worker = await Tesseract.createWorker("eng", 1, {
        workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js",
        corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0"
      });
      try {
        const crop = document.createElement("canvas");
        crop.width = sample.width;
        crop.height = sample.height;
        const cropContext = crop.getContext("2d", { alpha: false });
        if (cropContext) cropContext.drawImage(sample, 0, 0);
        const result = await worker.recognize(crop, {}, { blocks: true });
        words = wordsFromRecognition(result && result.data);
        crop.width = 0;
      } finally {
        await worker.terminate();
      }
    } catch (error) {
      words = [];
    }
    return Logic.privacyFit(sample.width, sample.height, words, rules, loadPrivacyFractions());
    } finally {
      if (releaseSample) sample.width = 0;
    }
  }

  function privacyPreview(urls) {
    const wrap = el("div", { class: "privacy-previews" });
    const fractions = activePrivacyFit();
    (urls || []).forEach((url) => {
      const frame = el("div", { class: "privacy-frame" });
      const image = el("img", {
        class: "privacy-preview",
        src: url,
        alt: "Ticket photo with the customer area blocked"
      });
      const box = el("div", { class: "privacy-box" }, [
        el("span", { class: "privacy-label", text: "Blocked for privacy" })
      ]);
      const handle = el("button", {
        type: "button",
        class: "privacy-handle",
        "aria-label": "Resize privacy block"
      });
      placePrivacyBox(box, fractions);
      box.append(handle);
      function layout() { layoutPrivacyImage(image, frame); }
      image.addEventListener("load", layout);
      window.addEventListener("resize", layout);
      if (image.complete) layout();
      handle.addEventListener("pointerdown", (event) => {
        if (event.button != null && event.button !== 0) return;
        event.preventDefault();
        try { handle.setPointerCapture(event.pointerId); } catch (error) { /* pointer capture is optional */ }
        const bounds = image.getBoundingClientRect();
        const start = activePrivacyFit();
        const originX = event.clientX;
        const originY = event.clientY;
        let latest = start;
        let frameId = 0;
        box.style.transformOrigin = "0 0";
        box.style.willChange = "transform";
        function fractionsFrom(ev) {
          const raw = {
            x: start.x || 0,
            y: start.y || 0,
            width: start.width + (ev.clientX - originX) / Math.max(1, bounds.width),
            height: start.height + (ev.clientY - originY) / Math.max(1, bounds.height)
          };
          return Logic.privacyPlace(raw);
        }
        function paint() {
          frameId = 0;
          const scaleX = latest.width / start.width;
          const scaleY = latest.height / start.height;
          box.style.transform = "scale(" + scaleX + ", " + scaleY + ")";
        }
        function move(ev) {
          latest = fractionsFrom(ev);
          if (frameId) return;
          frameId = requestAnimationFrame(paint);
        }
        function up(ev) {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          if (frameId) cancelAnimationFrame(frameId);
          try { handle.releasePointerCapture(ev.pointerId); } catch (error) { /* already released */ }
          latest = fractionsFrom(ev);
          privacyLive = {
            x: start.x || 0,
            y: start.y || 0,
            width: latest.width,
            height: latest.height,
            detected: (privacyLive && privacyLive.detected) || "saved"
          };
          if ((privacyLive.x || 0) < 0.03 && (privacyLive.y || 0) < 0.03) savePrivacyFractions(privacyLive);
          box.style.transform = "none";
          box.style.willChange = "auto";
          placePrivacyBox(box, privacyLive);
        }
        handle.addEventListener("pointermove", move, { passive: true });
        handle.addEventListener("pointerup", up, { passive: true });
        handle.addEventListener("pointercancel", up, { passive: true });
      });
      frame.append(image, box);
      wrap.append(frame);
    });
    wrap.append(el("p", {
      class: "privacy-note",
      text: "Customer details are blocked on this phone. The block stays in the top-left corner. Drag the corner to resize it. This phone remembers the size."
    }));
    return wrap;
  }

  function imageElementFromFile(file) {
    const url = URL.createObjectURL(file);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn't open that photo."));
      };
      image.src = url;
    });
  }

  async function pageCanvas(file) {
    let bitmap = null;
    try {
      if (typeof createImageBitmap === "function") bitmap = await bitmapForReader(file);
    } catch (error) {
      bitmap = null;
    }
    if (!bitmap) {
      try {
        bitmap = await imageElementFromFile(file);
      } catch (error) {
        return null;
      }
    }
    try {
      const size = Logic.ocrImageSize(bitmap.width, bitmap.height, 4000);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) return null;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const probe = cloneCanvas(canvas);
      grayscaleCanvas(probe);
      suppressGlare(probe);
      const angle = deskewAngle(probe);
      probe.width = 0;
      probe.height = 0;
      const straight = Math.abs(angle) >= 0.5 ? rotateCanvas(canvas, -angle) : canvas;
      const page = cropToPaper(straight);
      const source = cloneCanvas(page);
      canvas.width = 0;
      if (page !== canvas) page.width = 0;
      if (straight !== canvas && straight !== page) straight.width = 0;
      return source;
    } finally {
      if (bitmap && typeof bitmap.close === "function") bitmap.close();
    }
  }

  function blockedBlob(source) {
    const copy = cloneCanvas(source);
    const context = copy.getContext("2d", { alpha: false });
    if (context) paintPrivacyBlock(context, Logic.privacyBlock(copy.width, copy.height, activePrivacyFit()));
    return new Promise((resolve) => {
      copy.toBlob((blob) => {
        copy.width = 0;
        copy.height = 0;
        if (blob) blob.privacyBlocked = true;
        resolve(blob);
      }, "image/jpeg", 0.92);
    });
  }

  async function photoForReader(file) {
    const source = await pageCanvas(file);
    if (!source) return { image: file, previewUrl: "", source: null, release: function () {} };
    const canvases = [];
    const blocked = cloneCanvas(source);
    const blockedContext = blocked.getContext("2d", { alpha: false });
    if (!file.privacyBlocked && blockedContext) {
      paintPrivacyBlock(blockedContext, Logic.privacyBlock(blocked.width, blocked.height, activePrivacyFit()));
    }
    const previewUrl = file.privacyBlocked ? "" : blocked.toDataURL("image/jpeg", 0.92);
    const prepared = cloneCanvas(file.privacyBlocked ? source : blocked);
    grayscaleCanvas(prepared);
    suppressGlare(prepared);
    flattenLighting(prepared);
    thresholdCanvas(prepared);
    canvases.push(blocked, prepared);
    const crop = Logic.vehicleDetailCrop(prepared.width, prepared.height);
      const vehicleCanvas = document.createElement("canvas");
      vehicleCanvas.width = Math.max(1, crop.width * crop.scale);
      vehicleCanvas.height = Math.max(1, crop.height * crop.scale);
      const vehicleContext = vehicleCanvas.getContext("2d", { alpha: false, willReadFrequently: true });
      let vehicleImage = null;
      if (vehicleContext) {
        vehicleContext.drawImage(
          prepared,
          crop.x, crop.y, crop.width, crop.height,
          0, 0, vehicleCanvas.width, vehicleCanvas.height
        );
        thresholdCanvas(vehicleCanvas);
        vehicleImage = vehicleCanvas;
        canvases.push(vehicleCanvas);
      }
      const article = Logic.articleColumnCrop(prepared.width, prepared.height);
      const articleCanvas = document.createElement("canvas");
      articleCanvas.width = article.width;
      articleCanvas.height = article.height;
      const articleContext = articleCanvas.getContext("2d", { alpha: false });
      let articleImage = null;
      if (articleContext) {
        articleContext.drawImage(
          prepared,
          article.x, article.y, article.width, article.height,
          0, 0, article.width, article.height
        );
        articleImage = articleCanvas;
        canvases.push(articleCanvas);
      }
      return {
        image: prepared,
        vehicleImage: vehicleImage,
        articleImage: articleImage,
        previewUrl: previewUrl,
        source: null,
        release: function () {
          canvases.push(source);
          canvases.forEach((item) => {
            item.width = 0;
            item.height = 0;
          });
        }
      };
  }

  async function readWorkOrderPhotos(files, onProgress) {
    const mod = await import(TESSERACT_CDN);
    const Tesseract = (mod && typeof mod.createWorker === "function") ? mod : mod.default;
    if (!Tesseract || typeof Tesseract.createWorker !== "function") throw new Error("The reader did not load.");
    const worker = await Tesseract.createWorker("eng", 1, {
      workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/worker.min.js",
      corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0",
      logger(message) {
        if (message && message.status === "recognizing text") {
          onProgress({ progress: message.progress || 0 });
        }
      }
    });
    const parts = [];
    const previews = [];
    const sources = [];
    releasePrivacySources();
    try {
      for (let index = 0; index < files.length; index += 1) {
        onProgress({ index, count: files.length, progress: 0 });
        const prepared = await photoForReader(files[index]);
        files[index] = null;
        if (prepared.previewUrl) previews.push(prepared.previewUrl);
        if (prepared.source) sources.push(prepared.source);
        let data = null;
        try {
          await worker.setParameters({ tessedit_pageseg_mode: "6", tessedit_char_whitelist: "" });
          const result = await worker.recognize(prepared.image, {}, { blocks: true });
          data = result && result.data;
          let digitText = "";
          try {
            await worker.setParameters({
              tessedit_pageseg_mode: "6",
              tessedit_char_whitelist: "0123456789"
            });
            const digitResult = await worker.recognize(prepared.articleImage || prepared.image, {}, { text: true });
            digitText = digitResult && digitResult.data ? digitResult.data.text : "";
          } catch (digitError) {
            digitText = "";
          }
          await worker.setParameters({ tessedit_char_whitelist: "" });
          const lines = linesFromOcr(data);
          const joined = lines.length ? lines.map((line) => line.text).join("\n") : (data ? data.text : "");
          const corrected = Logic.applyDigitPass(joined, digitText);
          const correctedLines = corrected.split("\n");
          if (lines.length && correctedLines.length === lines.length) {
            lines.forEach((line, index) => {
              line.text = correctedLines[index];
            });
          }
          const parsed = Logic.parseWorkOrderText(corrected, {
            tokens: tokensFromOcr(data),
            rules: state.nameRules,
            lines: lines.length ? lines : null
          });
          if (index === 0 && prepared.vehicleImage) {
            const vehicleResult = await worker.recognize(prepared.vehicleImage, {}, { blocks: true });
            const vehicleText = vehicleResult && vehicleResult.data ? vehicleResult.data.text : "";
            const details = Logic.parseVehicleDetails(vehicleText || "");
            if (details.vehicle && (details.confident || !parsed.vehicleConfident)) {
              parsed.vehicle = details.vehicle;
              parsed.vehicleConfident = details.confident;
            }
          }
          parts.push(parsed);
        } finally {
          prepared.release();
          data = null;
        }
      }
    } finally {
      await worker.terminate();
    }
    privacySources = sources;
    const merged = Logic.mergeWorkOrders(parts);
    merged.previews = previews;
    return merged;
  }

  async function visionImage(blob) {
    const full = await blobToBase64(blob);
    if (full.length <= 6000000) return full;
    let bitmap = null;
    try {
      bitmap = await bitmapForReader(blob);
    } catch (error) {
      bitmap = null;
    }
    if (!bitmap) return full;
    try {
      const size = Logic.ocrImageSize(bitmap.width, bitmap.height, 2560);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) return full;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const smaller = await new Promise((resolve) => {
        canvas.toBlob((next) => {
          canvas.width = 0;
          canvas.height = 0;
          resolve(next);
        }, "image/jpeg", 0.9);
      });
      if (!smaller) return full;
      return blobToBase64(smaller);
    } finally {
      if (bitmap && typeof bitmap.close === "function") bitmap.close();
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const value = String(reader.result || "");
        const comma = value.indexOf(",");
        resolve(comma >= 0 ? value.slice(comma + 1) : value);
      };
      reader.onerror = () => reject(reader.error || new Error("Could not read the photo."));
      reader.readAsDataURL(blob);
    });
  }

  async function readVision(file) {
    if (!file || file.privacyBlocked !== true) return null;
    const session = state.session;
    const token = session && session.access_token ? session.access_token : "";
    const cfg = window.WORK_ORDER_CONFIG || {};
    const base = String(cfg.SUPABASE_URL || "").trim().replace(/\/$/, "");
    if (!token || !base) return null;
    const image = await visionImage(file);
    async function once() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      try {
        return await fetch(base + "/functions/v1/read-ticket", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + token,
            apikey: String(cfg.SUPABASE_ANON_KEY || ""),
            "Content-Type": "application/json"
          },
          body: JSON.stringify({ image: image }),
          signal: controller.signal
        });
      } finally {
        clearTimeout(timer);
      }
    }
    let response;
    try {
      response = await once();
      if (!response.ok) response = await once();
    } catch (error) {
      try {
        response = await once();
      } catch (again) {
        return null;
      }
    }
    if (!response || !response.ok) return null;
    try {
      const payload = await response.json();
      return Logic.visionToParsed(payload);
    } catch (error) {
      return null;
    }
  }

  async function readBlockedPhotos(files, onProgress) {
    releasePrivacySources();
    const parts = [];
    const previews = [];
    let usedGoogle = false;
    let usedPhone = false;
    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      onProgress({ index: index, count: files.length, progress: 0 });
      if (file) previews.push(URL.createObjectURL(file));
      let vision = null;
      if (file && file.privacyBlocked === true) {
        try {
          vision = await readVision(file);
        } catch (error) {
          vision = null;
        }
      }
      const local = await readWorkOrderPhotos([file], function () {});
      const combined = Logic.mergeReaderResults(vision, local);
      if (vision && (vision.jobs || []).length) usedGoogle = true;
      if (!vision || (local.jobs || []).some((job) => job && job.sourceArticle && !(vision.jobs || []).some((item) => item && item.sourceArticle === job.sourceArticle))) {
        usedPhone = true;
      }
      parts.push(combined);
    }
    const merged = Logic.mergeWorkOrders(parts);
    privacyPreviewUrls = previews.slice();
    merged.previews = previews.length ? previews : (merged.previews || []);
    if (usedGoogle && usedPhone) merged.reader = "Google and this phone";
    else if (usedGoogle) merged.reader = "Google";
    else merged.reader = "This phone";
    return merged;
  }

  function drawForm() {
    const review = state.photoReview;
    document.title = (review ? "Review ticket" : "Add ticket") + " · Work orders";
    const vehicleInput = el("input", {
      id: "vehicle",
      type: "text",
      name: "wol-vehicle",
      maxlength: "120",
      required: true,
      autocomplete: "off",
      autocorrect: "off",
      spellcheck: "false",
      placeholder: "Year make model"
    });
    const dateInput = el("input", {
      id: "ticket-date",
      type: "date",
      required: true,
      value: Logic.chicagoDate(new Date())
    });
    const alreadyInput = el("input", {
      id: "already-completed",
      type: "checkbox"
    });
    const completedInput = el("input", {
      id: "completed-on",
      type: "date",
      value: dateInput.value,
      max: Logic.chicagoDate(new Date())
    });
    const completedField = el("label", { class: "field completed-on", hidden: true }, [
      el("span", { text: "Completed on" }),
      completedInput
    ]);
    const rtiBox = el("input", { id: "rti-backdate", type: "checkbox" });
    const rtiInput = el("input", {
      id: "rti-on",
      type: "date",
      value: dateInput.value,
      max: Logic.chicagoDate(new Date())
    });
    const rtiField = el("label", { class: "field completed-on", hidden: true }, [
      el("span", { text: "RTI on" }),
      rtiInput
    ]);
    let ticketDateSnapshot = dateInput.value;
    function showDateField(box, field, input) {
      const on = box.checked;
      field.hidden = !on;
      if (on) {
        field.removeAttribute("hidden");
        if (!input.value) input.value = dateInput.value;
        input.max = Logic.chicagoDate(new Date());
      } else {
        field.setAttribute("hidden", "");
      }
    }
    alreadyInput.addEventListener("change", () => showDateField(alreadyInput, completedField, completedInput));
    rtiBox.addEventListener("change", () => showDateField(rtiBox, rtiField, rtiInput));
    dateInput.addEventListener("change", () => {
      if (alreadyInput.checked && (!completedInput.value || completedInput.value === ticketDateSnapshot)) {
        completedInput.value = dateInput.value;
      }
      if (rtiBox.checked && (!rtiInput.value || rtiInput.value === ticketDateSnapshot)) {
        rtiInput.value = dateInput.value;
      }
      ticketDateSnapshot = dateInput.value;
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
          const parsed = Logic.parseHoursInput(raw);
          if (parsed == null) throw new Error("hours");
          sum += parsed;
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
      row.querySelector(".job-hours-input").addEventListener("input", () => {
        updateLive();
        refreshSoldButton(row);
      });
      row.querySelector(".job-name-input").addEventListener("input", () => refreshSoldButton(row));
      refreshSoldButton(row);
    }

    function refreshSoldButton(row) {
      const existing = row.querySelector(".sold-alignment");
      if (existing) existing.remove();
      const name = row.querySelector(".job-name-input").value;
      const raw = hoursInputValue(row.querySelector(".job-hours-input").value);
      let tenths = null;
      try {
        if (raw) tenths = Logic.parseHoursInput(raw);
      } catch (error) {
        tenths = null;
      }
      if (tenths == null) return;
      const action = Logic.alignmentAction({ name: name, tenths: tenths });
      if (!action) return;
      const button = el("button", {
        type: "button",
        class: "button-small sold-alignment",
        text: action === "sell" ? "Sold alignment" : "Undo sold"
      });
      button.addEventListener("click", () => {
        const next = Logic.soldAlignmentPatch({ name: name, tenths: tenths });
        if (!next) return;
        row.querySelector(".job-name-input").value = next.name;
        row.querySelector(".job-hours-input").value = Logic.formatHours(next.tenths);
        updateLive();
        refreshSoldButton(row);
      });
      row.append(button);
    }

    function addRow(fluids) {
      const row = el("div", { class: "edit-job" }, [
        el("input", Object.assign({
          class: "job-name-input",
          maxlength: "160",
          "aria-label": "Job name"
        }, nameEditorAttributes("Job name"))),
        el("input", {
          class: "job-hours-input",
          type: "text",
          inputmode: "decimal",
          placeholder: "0.0",
          "aria-label": "Hours"
        }),
        el("button", { type: "button", class: "button-small remove-job", text: "Remove" }),
        dragHandle(),
        el("div", { class: "job-fluids" }, [fluidEditor(fluids || [])])
      ]);
      bindRow(row);
      list.append(row);
      return row;
    }

    if (review && review.jobs && review.jobs.length) {
      if (review.vehicle && review.vehicle !== "Unknown vehicle") vehicleInput.value = review.vehicle;
      if (review.vehicleUncertain) vehicleInput.classList.add("is-uncertain");
      if (review.date) dateInput.value = review.date;
      review.jobs.forEach((job) => {
        const row = addRow(job.fluids);
        row.querySelector(".job-name-input").value = job.name;
        row.querySelector(".job-hours-input").value = Logic.formatHours(job.tenths);
        if (job.uncertainHours) {
          row.classList.add("is-uncertain");
          row.dataset.uncertain = "1";
          row.append(el("p", { class: "uncertain-note", text: "Check this line" }));
        }
      });
      updateLive();
    } else {
      addRow();
      addRow();
      addRow();
    }
    enableJobDrag(list, ".edit-job");

    const form = el("form", { id: "ticket-form", class: "card" }, [
      el("h1", { text: review ? "Review ticket" : "Add ticket" }),
      el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })]),
      el("p", {
        class: "lede",
        text: review
          ? "Lines in yellow need a look. Edit them, then save."
          : "Type the jobs here, or use Add ticket or Camera to read a photo and save it in one step."
      }),
      review && review.previews && review.previews.length ? privacyPreview(review.previews) : null,
      review && review.reader ? el("p", {
        class: "reader-note",
        text: review.reader === "Google"
          ? "Read by Google"
          : review.reader === "This phone"
            ? "Read on this phone"
            : "Read by Google and this phone"
      }) : null,
      el("button", {
        type: "button",
        class: "button-small",
        text: "Camera",
        onclick: () => openPhotoChoices(null)
      }),
      el("label", { class: "field" }, [el("span", { text: "Vehicle" }), vehicleInput]),
      el("label", { class: "field" }, [el("span", { text: "Date" }), dateInput]),
      el("label", { class: "check-field" }, [
        alreadyInput,
        el("span", { text: "Already completed" })
      ]),
      completedField,
      el("label", { class: "check-field" }, [
        rtiBox,
        el("span", { text: "RTI" })
      ]),
      rtiField,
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
        let tenths = Logic.parseHoursInput(raw);
        if (tenths == null) {
          setError("Enter hours like .8, 0.8, or 1.");
          return;
        }
        if (tenths < 0 || tenths > 200) {
          setError("Hours must be between 0 and 20.");
          return;
        }
        const ruled = Logic.applyJobNameRule(state.nameRules, name, "");
        jobs.push({ name: ruled || name, tenths, fluids: readFluidEditor(row) });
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
      let completedAt = null;
      if (alreadyInput.checked) {
        const doneOn = completedInput.value;
        if (!Logic.parseCivilDate(doneOn)) {
          setError("Enter the date it was completed.");
          return;
        }
        if (Logic.isFutureCivilDate(doneOn)) {
          setError("Completed date can't be in the future.");
          return;
        }
        completedAt = Logic.chicagoNoon(doneOn);
      }
      let rtiAt = null;
      if (rtiBox.checked) {
        const rtiOn = rtiInput.value;
        if (!Logic.parseCivilDate(rtiOn)) {
          setError("Enter the RTI date.");
          return;
        }
        if (Logic.isFutureCivilDate(rtiOn)) {
          setError("RTI date can't be in the future.");
          return;
        }
        rtiAt = Logic.chicagoNoon(rtiOn);
      }
      state.saving = true;
      submit.disabled = true;
      setStatus("Saving…");
      try {
        const created = await state.api.createTicket({ id, date, vehicle, jobs, completedAt, rtiAt });
        if (review) {
          created.vehicleUncertain = Boolean(review.vehicleUncertain);
          created.checkHours = Boolean(review.checkHours);
          if (created.vehicleUncertain) uncertainMarks.vehicles.add(created.id);
          if (created.checkHours) uncertainMarks.checks.add(created.id);
          const rows = [...list.querySelectorAll(".edit-job")];
          created.jobs.forEach((job, index) => {
            const row = rows[index];
            if (!row || row.dataset.uncertain !== "1") return;
            job.uncertainHours = true;
            uncertainMarks.hours.add(job.id);
          });
        }
        state.photoReview = null;
        releasePrivacySources();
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

  function drawInvites() {
    document.title = "Invite someone · Work orders";
    const list = el("div", { class: "invite-list" });
    state.invites.forEach((invite) => {
      const used = Boolean(invite.used_at);
      const expired = invite.expires_at && Date.parse(invite.expires_at) < Date.now();
      const status = used ? "Used" : expired ? "Expired" : "Open";
      const row = el("div", { class: "invite-row" }, [
        el("p", { class: "invite-link", text: Logic.inviteLink(invite.code) }),
        el("p", { text: status })
      ]);
      if (!used) {
        const canShare = typeof navigator.share === "function";
        row.append(el("button", {
          type: "button",
          class: "button-small",
          text: canShare ? "Share" : "Copy link",
          onclick: async () => {
            const link = Logic.inviteLink(invite.code);
            if (typeof navigator.share === "function") {
              try {
                await navigator.share({ text: "Make your account here: " + link });
                setStatus("Link shared");
                return;
              } catch (error) {
                if (error && error.name === "AbortError") return;
              }
            }
            try {
              await navigator.clipboard.writeText(link);
              setStatus("Link copied");
            } catch (error) {
              setStatus(link);
            }
          }
        }));
        row.append(el("button", {
          type: "button",
          class: "button-small",
          text: "Revoke",
          onclick: async () => {
            try {
              await state.api.revokeInvite(invite.code);
              state.invites = state.invites.filter((item) => item.code !== invite.code);
              setStatus("Revoked");
              render();
            } catch (error) {
              setError(error.message || "Could not revoke the invite.");
            }
          }
        }));
      }
      list.append(row);
    });
    const create = el("button", { type: "button", class: "button-primary", text: "Create invite link" });
    create.addEventListener("click", async () => {
      if (state.saving) return;
      state.saving = true;
      setError("");
      try {
        const code = Logic.createInviteCode();
        await state.api.createInvite(code);
        state.invites = [{ code, created_at: new Date().toISOString(), used_at: null, expires_at: null }].concat(state.invites);
        state.notice = Logic.inviteLink(code);
        state.saving = false;
        render();
      } catch (error) {
        state.saving = false;
        setError(error.message || "Could not create an invite.");
      }
    });
    return shell([
      el("p", { class: "back" }, [el("a", { href: "#", text: "All tickets" })]),
      el("h1", { text: "Invite someone" }),
      el("p", { class: "lede", text: "Each link creates one account. Send it to the person you choose." }),
      create,
      list
    ]);
  }

  function viewFor(route) {
    if (state.passwordSetup && state.session) return drawSetPassword();
    if (!state.session) {
      const screen = Logic.inviteScreen(state.inviteCode, state.inviteStatus, state.authChoice);
      if (screen === "checking") {
        document.title = "Work orders";
        return shell(el("p", { class: "loading", text: "Checking the invite…" }));
      }
      if (screen === "signup") return drawSignUp();
      return drawSignIn();
    }
    if (state.loading && state.tickets.length === 0 && route.name !== "new" && route.name !== "invites") return drawLoading();
    if (route.name === "new") return drawForm();
    if (route.name === "invites") return drawInvites();
    if (route.name === "daily") return drawDaily(route);
    if (route.name === "ticket") return drawTicket(route.id);
    return drawHistory();
  }

  function drawLoading() {
    document.title = "Work orders";
    return shell(el("p", { class: "loading", text: "Loading tickets…" }));
  }

  function screenMode() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (width >= 1000 && width > height) return "columns";
    if (width >= 700 && height >= 700 && width <= height) return "rows";
    return "single";
  }

  function dualPage(mode) {
    const route = currentRoute();
    const detail = route.name === "ticket"
      ? ticketBlocks(route.id)
      : [el("div", { class: "pane-empty" }, [
          el("h1", { text: "Open a ticket" }),
          el("p", { text: "The list stays on the other side of the fold." })
        ])];
    if (route.name === "ticket") {
      const ticket = state.tickets.find((item) => item.id === route.id);
      document.title = ticket ? ticket.vehicle + " · Work orders" : "Work orders";
    } else {
      document.title = "Work orders";
    }
    return shell(el("div", { class: "dual dual-" + mode }, [
      el("section", { class: "pane pane-list", "aria-label": "Tickets" }, historyBlocks()),
      el("section", { class: "pane pane-detail", "aria-label": "Open ticket" }, detail)
    ]), { wide: true });
  }

  function render(options) {
    if (dragSession) dragSession.finish(false);
    const route = currentRoute();
    const mode = screenMode();
    document.documentElement.dataset.screen = mode;
    state.editing = Boolean(state.session) && route.name === "new";
    if (state.editing && document.getElementById("ticket-form") && !state.reviewFresh) {
      const banner = document.querySelector("[data-error]");
      if (banner) banner.textContent = state.error || "";
      const status = document.querySelector("[data-status]");
      if (status) status.textContent = state.status || "";
      const notice = document.querySelector("[data-notice]");
      if (notice) notice.textContent = state.notice || "";
      return;
    }
    state.reviewFresh = false;
    const resetScroll = Boolean(options && options.resetScroll);
    const y = resetScroll ? 0 : window.scrollY;
    const dual = mode !== "single" && state.session && !state.passwordSetup && (route.name === "history" || route.name === "ticket");
    mount(dual ? dualPage(mode) : viewFor(route));
    window.scrollTo(0, y);
  }

  function markStandalone() {
    let standalone = window.navigator.standalone === true;
    try {
      if (window.matchMedia("(display-mode: standalone)").matches) standalone = true;
      if (window.matchMedia("(display-mode: fullscreen)").matches) standalone = true;
    } catch (error) { /* keep the navigator flag */ }
    document.documentElement.classList.toggle("is-standalone", standalone);
  }

  async function refresh() {
    if (!state.session || state.passwordSetup || reorderDepth > 0) return;
    if (dragSession && dragSession.tracking) return;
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
      if (typeof state.api.listJobNameRules === "function") {
        try {
          state.nameRules = await state.api.listJobNameRules();
        } catch (rulesError) {
          if (!Logic.isMissingRulesTable(rulesError.message)) throw rulesError;
          state.nameRules = [];
        }
      }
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
    state.photoChoice = false;
    if (route.name !== "new") {
      state.photoReview = null;
      releasePrivacySources();
    }
    if (route.name === "ticket" && state.session && !state.tickets.some((ticket) => ticket.id === route.id)) {
      state.loading = true;
    }
    render({ resetScroll: true });
    if (state.session && !state.passwordSetup && route.name !== "new") refresh();
    if (state.session && route.name === "invites" && typeof state.api.listInvites === "function") {
      state.api.listInvites().then((invites) => {
        state.invites = invites;
        if (currentRoute().name === "invites") render();
      }).catch((error) => {
        setError(error.message || "Could not load invites.");
      });
    }
  }

  function onVisible() {
    if (document.visibilityState === "hidden") {
      if (dragSession) dragSession.finish(dragSession.tracking);
      return;
    }
    if (document.visibilityState === "visible") markStandalone();
    if (!state.session || state.editing || state.passwordSetup || reorderDepth > 0) return;
    refresh();
  }

  function sideBandWidth() {
    const ua = navigator.userAgent || "";
    if (!/iPhone/.test(ua) || navigator.maxTouchPoints < 1) return 0;
    if (window.visualViewport && window.visualViewport.scale > 1.01) return 0;
    const gap = Math.round(screen.width - window.innerWidth);
    if (gap < 40 || gap > 200) return 0;
    return gap;
  }

  function applySideBand() {
    const gap = sideBandWidth();
    document.documentElement.style.setProperty("--side-band", gap + "px");
    document.documentElement.classList.toggle("has-side-band", gap > 0);
  }

  async function resolveInvite() {
    if (state.session || !state.inviteCode) return;
    if (!state.api || typeof state.api.inviteStatus !== "function") {
      state.inviteStatus = "unavailable";
      if (!state.session) render();
      return;
    }
    try {
      const status = await state.api.inviteStatus(state.inviteCode);
      if (state.session) {
        clearInviteFromUrl();
        state.inviteCode = "";
        return;
      }
      const known = ["open", "used", "missing", "expired", "invalid"];
      state.inviteStatus = known.indexOf(status) === -1 ? "unavailable" : status;
    } catch (error) {
      if (state.session) return;
      state.inviteStatus = "unavailable";
    }
    if (state.inviteStatus !== "open" && state.inviteStatus !== "unavailable" && state.inviteStatus !== "unknown") {
      clearInviteFromUrl();
      if (!state.notice) {
        state.notice = state.inviteStatus === "used"
          ? "This invite was already used. Sign in with your account."
          : "This invite is missing or expired. Sign in if you already have an account.";
      }
    }
    if (!state.session) render();
  }

  async function onSignOut() {
    state.passwordSetup = false;
    try {
      await state.api.signOut();
    } catch (error) {
      setError(error.message || "Could not sign out.");
    }
  }

  let privacyQueue = [];
  let privacyBusy = false;
  let ignoreClickUntil = 0;
  let pickerSerial = 0;

  document.addEventListener("click", (event) => {
    if (Date.now() < ignoreClickUntil) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  function swallowNextClick() {
    ignoreClickUntil = Date.now() + 700;
  }

  function armPicker(input) {
    if (!input) return;
    pickerSerial += 1;
    input.dataset.picker = String(pickerSerial);
    input.value = "";
    input.click();
  }

  function takePickerFiles(input) {
    const stamp = input && input.dataset ? input.dataset.picker : "";
    const files = Array.from(input && input.files || []);
    if (input) {
      input.value = "";
      input.dataset.picker = "";
    }
    if (!stamp || !files.length || privacyBusy || state.saving) return [];
    return files;
  }

  function beginPrivacy(files) {
    privacyQueue = privacyQueue.concat(Array.from(files || []));
    state.addChoice = false;
    state.addAnother = false;
    if (!state.privacyGate) showNextPrivacy();
  }

  async function showNextPrivacy() {
    const file = privacyQueue.shift();
    if (!file) {
      state.privacyGate = null;
      // Never ask for another page: tickets print "Page 1 of 2" even when only
      // one page has jobs. Read what was taken; Add page is on the ticket.
      if (pageShots.length) finishPages();
      else render();
      return;
    }
    setStatus("Covering the customer area…");
    state.privacyGate = null;
    state.addAnother = false;
    render();
    const source = await pageCanvas(file);
    if (!source) {
      privacyQueue = [];
      setStatus("");
      setError("Couldn't open that photo.");
      render();
      return;
    }
    releasePrivacySources();
    privacySources = [source];
    setStatus("Fitting the privacy box…");
    try {
      const fit = await detectPrivacyFit(source);
      privacyLive = fit && fit.detected && fit.detected !== "none" ? fit : null;
      if (privacyLive && !privacyLive.uncertain && (privacyLive.x || 0) < 0.03 && (privacyLive.y || 0) < 0.03) savePrivacyFractions(privacyLive);
    } catch (error) {
      /* the remembered size still covers the corner */
    }
    const previewUrl = await new Promise((resolve) => {
      source.toBlob((blob) => {
        resolve(blob ? URL.createObjectURL(blob) : "");
      }, "image/jpeg", 0.92);
    });
    if (!previewUrl) {
      source.width = 0;
      privacySources = [];
      setStatus("");
      setError("Couldn't open that photo.");
      render();
      return;
    }
    state.privacyGate = { previewUrl: previewUrl };
    setStatus("");
    render();
  }

  async function acceptPrivacy() {
    if (privacyBusy || state.saving) return;
    const source = privacySources[0];
    if (!source || !source.width) return;
    privacyBusy = true;
    state.privacyGate = null;
    setStatus("Covering the customer area…");
    swallowNextClick();
    render();
    try {
      const blob = await blockedBlob(source);
      releasePrivacySources();
      if (!blob || blob.privacyBlocked !== true) {
        setStatus("");
        setError("Couldn't cover that photo.");
        render();
        return;
      }
      pageShots.push(blob);
      if (privacyQueue.length) {
        showNextPrivacy();
        return;
      }
      state.addChoice = false;
      if (pageShots.length) {
        finishPages();
        return;
      }
      setStatus("");
      render();
    } finally {
      privacyBusy = false;
    }
  }

  function cancelPrivacy() {
    privacyQueue = [];
    releasePrivacySources();
    state.privacyGate = null;
    setStatus("");
    if (pageShots.length) finishPages();
    else render();
  }

  function photoSheets() {
    if (state.privacyGate) {
      return el("div", { class: "page-sheet privacy-gate" }, [
        el("p", { text: "Customer area blocked" }),
        privacyLive && privacyLive.uncertain ? el("p", { class: "read-banner", text: "Check the privacy box. The job header was not found, so it stays above the jobs." }) : null,
        el("div", { class: "privacy-body" }, [
          privacyPreview([state.privacyGate.previewUrl])
        ]),
        el("div", { class: "privacy-footer" }, [
          el("button", { type: "button", class: "button-primary", text: "Continue", onclick: () => acceptPrivacy() }),
          el("button", { type: "button", class: "button-small", text: "Cancel", onclick: () => cancelPrivacy() })
        ])
      ]);
    }
    if (state.addChoice) {
      return el("div", { class: "page-sheet" }, [
        el("p", { text: state.error || (pageTicket ? "Add a photo to this ticket" : "Add from photos") }),
        el("button", { type: "button", class: "button-primary", text: "Take photos", onclick: () => startCamera(pageTicket) }),
        el("button", { type: "button", class: "button-small", text: "Choose photos", onclick: () => startLibrary(pageTicket) }),
        pageTicket ? null : el("button", {
          type: "button",
          class: "button-small",
          text: "Enter manually",
          onclick: () => {
            state.addChoice = false;
            pageTicket = null;
            location.hash = "new";
          }
        }),
        el("button", {
          type: "button",
          class: "text-button",
          text: "Cancel",
          onclick: () => {
            state.addChoice = false;
            pageTicket = null;
            render();
          }
        })
      ]);
    }
    if (!pageShots.length) return null;
    return el("div", { class: "page-sheet" }, [
      el("p", { text: "Page " + pageShots.length + " added." }),
      el("button", { type: "button", class: "button-primary", text: "Add another page", onclick: () => addAnotherPage() }),
      el("button", { type: "button", class: "button-small", text: "Done", onclick: () => finishPages() }),
      el("button", {
        type: "button",
        class: "text-button",
        text: "Cancel",
        onclick: () => {
          pageShots = [];
          pageTicket = null;
          render();
        }
      })
    ]);
  }

  function openPhotoChoices(ticket) {
    if (!state.session || state.saving || state.passwordSetup) return;
    pageTicket = ticket || null;
    pageShots = [];
    state.addChoice = true;
    state.photoChoice = false;
    render();
  }

  function startCamera(ticket) {
    if (!state.session || state.saving || state.passwordSetup) return;
    pageTicket = ticket || null;
    pageShots = [];
    armPicker(cameraInput);
  }

  function startPagePicker(ticket) {
    if (!state.session || state.saving || state.passwordSetup) return;
    pageTicket = ticket || null;
    pageShots = [];
    pageBatch = true;
    state.addChoice = false;
    state.photoChoice = false;
    state.addAnother = false;
    armPicker(photoInput);
  }

  function addAnotherPage() {
    if (privacyBusy || state.saving) return;
    pageBatch = true;
    state.addAnother = false;
    armPicker(photoInput);
  }

  function startLibrary(ticket) {
    if (!state.session || state.saving || state.passwordSetup || privacyBusy) return;
    pageBatch = false;
    pageTicket = ticket || null;
    pageShots = [];
    armPicker(photoInput);
  }

  function photoReadFailed(ticket) {
    state.saving = false;
    setStatus("");
    state.photoChoice = false;
    state.addChoice = true;
    pageTicket = ticket || null;
    pageShots = [];
    setError("Couldn't read that, try again closer and flatter");
    render();
  }

  function onCameraPhoto() {
    const files = takePickerFiles(cameraInput);
    if (!files.length) return;
    beginPrivacy([files[0]]);
  }

  function onLibraryPhotos() {
    const files = takePickerFiles(photoInput);
    if (!files.length) return;
    beginPrivacy(files);
  }

  function finishPages() {
    if (state.saving) return;
    const files = pageShots.slice();
    const ticket = pageTicket;
    pageShots = [];
    pageTicket = null;
    pageBatch = false;
    state.addChoice = false;
    state.addAnother = false;
    state.privacyGate = null;
    swallowNextClick();
    if (!files.length) {
      render();
      return;
    }
    readChosenPhotos(files, ticket);
  }

  async function readChosenPhotos(files, ticket) {
    state.saving = true;
    state.photoChoice = false;
    setError("");
    setStatus("Reading photo…");
    render();
    try {
      const parsed = await readBlockedPhotos(files, (update) => {
        const current = (update.index || 0) + 1;
        const count = update.count || files.length;
        const percent = Math.round((update.progress || 0) * 100);
        setStatus("Reading photo " + current + " of " + count + "… " + percent + "%");
      });
      if (ticket) {
        releasePrivacySources();
        await mergePhotoIntoTicket(ticket, parsed);
        return;
      }
      releasePrivacySources();
      await savePhotoTicket(parsed);
    } catch (error) {
      releasePrivacySources();
      state.saving = false;
      setStatus("");
      setError(error.message || "Could not read the photo. Retake it, or add the ticket yourself.");
      render();
    }
  }

  function flagStorageKey(ticketId) {
    return "work-order-read-flags:" + ticketId;
  }

  function rememberReadFlags(ticketId, flags) {
    try {
      localStorage.setItem(flagStorageKey(ticketId), JSON.stringify({
        banners: flags.banners || [],
        jobs: flags.jobs || []
      }));
    } catch (error) { /* storage can be blocked */ }
  }

  function readFlags(ticketId) {
    try {
      const parsed = JSON.parse(localStorage.getItem(flagStorageKey(ticketId)) || "");
      if (!parsed || typeof parsed !== "object") return { banners: [], jobs: [] };
      return {
        // Old saved page-count nags ("This is page 1 of 2...") are not shown.
        banners: Array.isArray(parsed.banners) ? parsed.banners.filter((text) => text && !/page \d+ of \d+|another page was not included|missing page/i.test(text)) : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : []
      };
    } catch (error) {
      return { banners: [], jobs: [] };
    }
  }

  function clearReadJob(ticket, job) {
    uncertainMarks.hours.delete(job.id);
    job.uncertainHours = false;
    const flags = readFlags(ticket.id);
    flags.jobs = flags.jobs.filter((id) => id !== job.id);
    rememberReadFlags(ticket.id, flags);
  }

  function clearReadBanners(ticket) {
    const flags = readFlags(ticket.id);
    flags.banners = [];
    rememberReadFlags(ticket.id, flags);
  }

  function showReadingReview(draft) {
    state.photoReview = draft;
    state.reviewFresh = true;
    state.saving = false;
    setStatus("");
    setError("");
    if (currentRoute().name !== "new") location.hash = "new";
    else render();
  }

  async function openPhotoReview(parsed) {
    const draft = Logic.ticketDraftFromReading(parsed, Logic.chicagoDate(new Date()));
    if (!draft) {
      releasePrivacySources();
      photoReadFailed(null);
      return;
    }
    draft.previews = (parsed && parsed.previews) || [];
    draft.reader = (parsed && parsed.reader) || "";
    showReadingReview(draft);
  }

  async function savePhotoTicket(parsed) {
    const draft = Logic.ticketDraftFromReading(parsed, Logic.chicagoDate(new Date()));
    if (!draft) {
      photoReadFailed(null);
      return;
    }
    const id = Logic.ticketId(draft.date, draft.vehicle);
    if (state.tickets.some((item) => item.id === id)) {
      state.saving = false;
      setStatus("");
      setError("A ticket for this date and vehicle already exists.");
      render();
      return;
    }
    setStatus("Saving…");
    const created = await state.api.createTicket({
      id: id,
      date: draft.date,
      vehicle: draft.vehicle,
      jobs: draft.jobs
    });
    created.vehicleUncertain = draft.vehicleUncertain;
    created.checkHours = Boolean(draft.checkHours);
    if (draft.vehicleUncertain) uncertainMarks.vehicles.add(created.id);
    if (draft.checkHours) uncertainMarks.checks.add(created.id);
    created.jobs.forEach((job, index) => {
      const source = draft.jobs[index] || {};
      job.uncertainHours = Boolean(source.uncertainHours);
      job.sourceHeader = source.sourceHeader || "";
      job.sourceArticle = source.sourceArticle || "";
      job.sourceTenths = source.sourceTenths;
      rememberScan(job);
      if (job.uncertainHours) uncertainMarks.hours.add(job.id);
    });
    rememberReadFlags(created.id, {
      banners: draft.banners || [],
      jobs: created.jobs.filter((job) => job.uncertainHours).map((job) => job.id)
    });
    noteLocalEdit();
    state.tickets = [created, ...state.tickets.filter((item) => item.id !== created.id)];
    state.saving = false;
    state.photoChoice = false;
    state.addAnother = false;
    pageTicket = created;
    pageBatch = true;
    setStatus(draft.checkHours ? "Check the hours" : "Saved");
    setError("");
    if (currentRoute().name === "ticket" && currentRoute().id === id) render({ resetScroll: true });
    else location.hash = id;
  }

  async function mergePhotoIntoTicket(ticket, parsed) {
    const plan = Logic.mergeParsedJobs(ticket.jobs, parsed.jobs || []);
    if (!plan.fluidUpdates.length && !plan.added.length) {
      state.saving = false;
      setStatus("");
      setError("Nothing new in that photo.");
      render();
      return;
    }
    setStatus("Saving…");
    for (const update of plan.fluidUpdates) {
      await state.api.updateJob(update.id, { fluids: update.fluids });
      const job = ticket.jobs.find((item) => item.id === update.id);
      if (job) job.fluids = update.fluids;
    }
    let position = ticket.jobs.reduce((max, job) => Math.max(max, job.position || 0), -1) + 1;
    for (const job of plan.added) {
      if (ticket.jobs.length >= 50) break;
      const created = await state.api.addJob(ticket.id, {
        name: job.name,
        tenths: job.tenths,
        position: position
      });
      position += 1;
      created.fluids = job.fluids || [];
      created.uncertainHours = Boolean(job.uncertainHours || job.lowConfidence) || job.tenths > Logic.JOB_HOURS_LIMIT;
      created.sourceHeader = job.sourceHeader;
      created.sourceArticle = job.sourceArticle;
      created.sourceTenths = job.sourceTenths;
      if (created.fluids.length) {
        await state.api.updateJob(created.id, { fluids: created.fluids });
      }
      rememberScan(created);
      if (created.uncertainHours) uncertainMarks.hours.add(created.id);
      ticket.jobs.push(created);
    }
    noteLocalEdit();
    state.saving = false;
    state.addAnother = false;
    pageTicket = ticket;
    pageBatch = true;
    const checkHours = Logic.hoursLookWrong(ticket.jobs);
    ticket.checkHours = Boolean(ticket.checkHours) || checkHours;
    if (ticket.checkHours) uncertainMarks.checks.add(ticket.id);
    setStatus(ticket.checkHours ? "Check the hours" : "Saved");
    setError("");
    render();
  }

  function start(api) {
    if (started) return;
    if (!Logic) {
      renderStaticMessage("Checklist", "The page scripts did not load.");
      return;
    }
    started = true;
    state.api = api;
    photoInput = el("input", {
      type: "file",
      accept: "image/*",
      multiple: true,
      "aria-hidden": "true"
    });
    cameraInput = el("input", {
      type: "file",
      accept: "image/*",
      capture: "environment",
      "aria-hidden": "true"
    });
    photoInput.style.cssText = "position:fixed;left:-120px;top:0;width:1px;height:1px;opacity:0";
    cameraInput.style.cssText = photoInput.style.cssText;
    photoInput.addEventListener("change", () => { onLibraryPhotos(); });
    cameraInput.addEventListener("change", () => { onCameraPhoto(); });
    document.body.appendChild(photoInput);
    document.body.appendChild(cameraInput);
    const authCallback = Logic.readAuthCallback(location.href);
    state.inviteCode = Logic.readInviteCode(location.href);
    state.inviteStatus = state.inviteCode ? "unknown" : "";
    if (Logic.needsPasswordSetup(authCallback, "")) state.passwordSetup = true;
    window.addEventListener("hashchange", onHashChange);
    document.addEventListener("visibilitychange", onVisible);
    const remeasureTopbar = () => {
      markStandalone();
      applySideBand();
    };
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", remeasureTopbar);
    }
    window.addEventListener("orientationchange", remeasureTopbar);
    window.addEventListener("pageshow", remeasureTopbar);
    let lastScreen = screenMode();
    markStandalone();
    applySideBand();
    window.addEventListener("resize", () => {
      remeasureTopbar();
      const next = screenMode();
      if (next === lastScreen) return;
      lastScreen = next;
      render();
    });
    if (typeof api.subscribe === "function") {
      api.subscribe(() => {
        if (!state.session || state.editing) return;
        refresh();
      });
    }
    api.onAuthChange((event, session) => {
      const authEvent = typeof event === "string" ? event : "";
      const nextSession = session === undefined ? event : session;
      if (authEvent === "PASSWORD_RECOVERY") state.passwordSetup = true;
      const previous = state.session && state.session.user ? state.session.user.id : null;
      const next = nextSession && nextSession.user ? nextSession.user.id : null;
      state.session = nextSession || null;
      if (next) {
        clearAuthFromUrl();
        clearInviteFromUrl();
        Logic.forgetInviteCode();
        state.inviteCode = "";
      }
      if (!next) {
        state.tickets = [];
        state.loading = false;
        state.editing = false;
        render({ resetScroll: true });
        if (state.inviteCode && state.inviteStatus === "unknown" && !state.inviteCheckStarted) {
          state.inviteCheckStarted = true;
          resolveInvite();
        }
        return;
      }
      if (state.passwordSetup) {
        state.loading = false;
        render({ resetScroll: true });
        return;
      }
      // Defer the read so it does not run inside the auth callback lock.
      if (previous !== next || state.tickets.length === 0) {
        if (state.tickets.length === 0) state.loading = true;
        render();
        setTimeout(() => {
          if (!state.session || !state.session.user || state.session.user.id !== next) return;
          if (state.passwordSetup) return;
          refresh();
        }, 0);
      }
    });
  }

  function boot() {
    applySavedTheme();
    syncCameraSmiley();
    if (!Logic) {
      renderStaticMessage("Checklist", "The page scripts did not load.");
      return;
    }
    const problem = Logic.configProblem(window.WORK_ORDER_CONFIG);
    if (problem) {
      renderStaticMessage("Not configured", notConfiguredMessage(problem));
      return;
    }
    const authCallback = Logic.readAuthCallback(location.href);
    state.inviteCode = Logic.readInviteCode(location.href);
    state.passwordSetup = Logic.needsPasswordSetup(authCallback, "");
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
      // localStorage keeps the refresh token after the tab closes. A failed
      // storage probe would keep the session in memory only.
      const client = mod.createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storage: window.localStorage,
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

  window.WorkOrderApp = { start, showReadingReview, paintPrivacyBlock };
  // A local preview sets WORK_ORDER_MANUAL_START and passes its own client.
  if (!window.WORK_ORDER_MANUAL_START) boot();
})();
