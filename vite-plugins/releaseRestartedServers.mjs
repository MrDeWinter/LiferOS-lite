// Lets a restarted dev server's memory go. Vite restarts LiferOS's dev server in place whenever vite.config.ts
// or one of its plugins changes, and Vite 6 hands the new server the old one's environments (their module
// graphs, transformed code and plugin state) as options.previousEnvironments. Every closure Vite makes for the
// new server shares the scope that holds those options (its middlewares, its listen wrapper), so the old
// environments stayed reachable, and through them the server before, and so on: about 175 MB more for every
// restart, until the dev server had several GB (measured 2026-10-05 with a heap snapshot after one restart).
// When a server closes, its environments object is emptied: nothing reads it afterwards (the new server's
// init ignores previousInstance), and the chain is cut.

export function releaseRestartedServersPlugin() {
  return {
    name: 'liferos-release-restarted-servers',
    configureServer(server) {
      const environments = server.environments;
      server.httpServer?.once('close', () => {
        for (const name of Object.keys(environments)) delete environments[name];
      });
    },
  };
}
