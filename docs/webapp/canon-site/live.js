/* SPDX-License-Identifier: GPL-3.0-only
 * Canon Studio now lives in the Canon repository (https://studio.canonchords.com/).
 * Preserve query parameters and hash payloads (#open=..., #song=...) across the redirect. */
(() => {
  "use strict";
  const target = "https://studio.canonchords.com/" + (window.location.search || "") + (window.location.hash || "");
  window.location.replace(target);
})();
