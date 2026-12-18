// After a restart or update of the router, the Admin is connected again a few seconds before the
// DAPPMANAGER has registered its calls there. A call in that gap used to fail with "no such procedure",
// and the page stayed on "Could not load" until somebody reloaded it. The same happens while the
// DAPPMANAGER itself is updated.
export const CORE_WAIT_MS = 60 * 1000;
export const RETRY_MS = 1000;
const PING = "ping.dappmanager.dnp.dappnode.eth";

// The router's own answer: the call reached nobody, so asking again can't do anything twice
const reachedNobody = e => /no_such_procedure/.test((e && e.error) || "");

const coreIsThere = session =>
  session.call(PING, [], {}).then(
    () => true,
    e => !reachedNobody(e)
  );

/** session.call, but waits for a DAPPMANAGER that is not back yet. Throws what session.call throws. */
export default async function callWhenReady(session, event, args, kwargs) {
  const giveUp = Date.now() + CORE_WAIT_MS;
  let wasThere = false;
  for (;;) {
    try {
      return await session.call(event, args, kwargs);
    } catch (e) {
      // It is there and still doesn't know this call: an older version. Asked twice, because it
      // registers its calls one after the other.
      if (!reachedNobody(e) || wasThere || Date.now() >= giveUp) throw e;
      wasThere = await coreIsThere(session);
      await new Promise(resolve => setTimeout(resolve, RETRY_MS));
      if (!session.isOpen) throw e;
    }
  }
}
