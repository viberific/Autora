/** A page's list that could not be read: said in its place, with a way to ask again. Never "there is nothing" (lib/poll.ts `useRead`). */
export const Unread = ({ what, again }: { what: string; again: () => void }) => (
  <div className="sched-error flow-error-row unread" role="alert">
    <span>{what} could not be read.</span>
    <button type="button" className="btn ghost" onClick={again}>Try again</button>
  </div>
);
