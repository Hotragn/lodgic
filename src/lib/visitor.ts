// An anonymous id per browser, so votes, rate limits and presence work without sign-in.
const KEY = "lodgic.visitor";

export function visitorId(): string {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return "anon";
  }
}

export function lastBoard(): string | null {
  try {
    return localStorage.getItem("lodgic.board");
  } catch {
    return null;
  }
}

export function rememberBoard(slug: string) {
  try {
    localStorage.setItem("lodgic.board", slug);
  } catch {
    /* private mode */
  }
}
