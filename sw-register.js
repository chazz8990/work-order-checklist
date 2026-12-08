(function () {
  if (!("serviceWorker" in navigator)) return;
  var version = "20261208c";
  var reloaded = false;
  var hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    // A first install taking control is not an update; only reload on an update.
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloaded) return;
    reloaded = true;
    try {
      if (sessionStorage.getItem("work-order-sw-reload") === version) return;
      sessionStorage.setItem("work-order-sw-reload", version);
    } catch (error) { /* reload anyway */ }
    location.reload();
  });
  // updateViaCache "none" makes the browser check the network for a new sw.js
  // instead of its HTTP cache (GitHub Pages caches files for 10 minutes).
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).then(function (registration) {
    function check() {
      try { registration.update().catch(function () {}); } catch (error) { /* offline */ }
    }
    check();
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") check();
    });
    window.addEventListener("pageshow", check);
    setInterval(check, 5 * 60 * 1000);
  }).catch(function () {});
})();
