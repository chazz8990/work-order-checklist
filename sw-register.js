(function () {
  if (!("serviceWorker" in navigator)) return;
  var version = "20261203k";
  var reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (reloaded) return;
    reloaded = true;
    try {
      if (sessionStorage.getItem("work-order-sw-reload") === version) return;
      sessionStorage.setItem("work-order-sw-reload", version);
    } catch (error) { /* reload anyway */ }
    location.reload();
  });
  navigator.serviceWorker.register("./sw.js?v=" + version).catch(function () {});
})();
