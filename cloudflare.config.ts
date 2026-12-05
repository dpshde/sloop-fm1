// The public SLOOP + Canon WebMIDI installer: static assets only (build/site, made by tools/build_site.py).
// A plain object (no `cf/config` import): this firmware repo has no package.json / node_modules.
// Deploy only through `mise run site:deploy`, which runs every test and safety gate first.
export default {
	accountId: "91ff2c2b757414041aeaa00896a8a43f",
	worker: {
		name: "sloop-install",
		compatibilityDate: "2026-12-01",
		workersDev: false,
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "404-page",
		},
		domains: ["sloop.dpslabs.dev"],
	},
};
