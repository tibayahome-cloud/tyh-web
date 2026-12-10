/**
 * Every homepage tile must land on a page that exists. The tiles are tested here against the real route tables, not a
 * copy of them: the app's top-level router (website pages, sign-in pages, the /app, /pro and /admin areas) and the client
 * area's own routes behind /app/*. A tile pointing at a path nobody serves would otherwise end on the catch-all (sign-in)
 * or, inside /app, on a blank screen, and no test that mocks the router would notice.
 *
 * Both sets of tiles are checked: the public site's (signed out, or signed in with a session the site cannot vouch for)
 * and the signed-in client home's, which points into the app. The native app's redirect from "/" to the client home is
 * covered by NativeRedirect.test.tsx, and the client home showing these tiles by Home.honestStates.test.tsx.
 */

import { matchRoutes } from "react-router-dom";
import { afterAll, describe, expect, it } from "vitest";

import { router } from "../routes";
import { buildRoutes as clientRoutes } from "../../domains/client/routes";
import { taskTiles } from "../../domains/website/components/TaskTiles";

// Importing the app router starts it listening to the page's history; stop it when this file is done.
afterAll(() => router.dispose());

const resolve = (to: string) => {
  const url = new URL(to, "https://tibayahome.test");
  const matches = matchRoutes(router.routes, url.pathname) ?? [];
  const leaf = matches[matches.length - 1]?.route;
  return { url, matches, leaf };
};

describe.each([
  ["the public site", false],
  ["the signed-in client home", true]
])("every tile on %s", (_where, inApp) => {
  it.each(taskTiles(inApp).map((tile) => [tile.label, tile.to] as const))("%s (%s) lands on a real page", (_label, to) => {
    const { url, matches, leaf } = resolve(to);

    expect(matches.length).toBeGreaterThan(0);
    // The top-level catch-all sends unknown paths to sign-in: landing there means the tile is broken.
    expect(leaf?.path).not.toBe("*");

    if (url.pathname.startsWith("/app/")) {
      expect(leaf?.path).toBe("/app/*");
      const inside = matchRoutes(clientRoutes(), url.pathname.slice("/app".length)) ?? [];
      const page = inside[inside.length - 1]?.route;
      expect(page, `no client page serves ${url.pathname}`).toBeDefined();
      expect(page?.index ?? false).toBe(false);
    }
  });

  it("never sends a booking tile into the app from the public site, nor out of it from the client home", () => {
    taskTiles(inApp).forEach((tile) => {
      expect(tile.to.startsWith("/app/"), `${tile.label}: ${tile.to}`).toBe(inApp);
    });
  });
});
