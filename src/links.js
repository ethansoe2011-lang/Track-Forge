/* Links into the game: the address with #track=<id> or #party=<code> at the end. */

const SHAPE = { track: /^#track=([a-z0-9_-]{4,40})$/i, party: /^#party=([a-z0-9]{5})$/i };

export const linkTo = (kind, id) => `${window.location.origin}${window.location.pathname}#${kind}=${id}`;
export const linked = (kind) => SHAPE[kind].exec(window.location.hash)?.[1] || null;

/* The address follows what is open, without a new step for the browser's Back button.
   Without an id, a link of this kind is taken out of the address. */
export function setAddress(kind, id = null) {
  if (!id && !linked(kind)) return;
  const { pathname, search } = window.location;
  window.history.replaceState(null, '', `${pathname}${search}${id ? `#${kind}=${id}` : ''}`);
}
