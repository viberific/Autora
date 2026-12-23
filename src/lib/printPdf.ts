/**
 * Prints a PDF of this app's own: the file itself, in the browser's print dialog, so letters stay letters and pages keep their size. The
 * browser's PDF viewer is given it in a frame nobody sees, and asked to print.
 */
let last: { frame: HTMLIFrameElement; url: string } | null = null;

export async function printPdf(address: string): Promise<void> {
  if (navigator.pdfViewerEnabled === false) throw new Error("this browser cannot print a PDF from here. Download it, and print it from there");
  const res = await fetch(address);
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  // Always as a PDF, whatever the file says it is: nothing in it can run on this page's origin.
  const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "application/pdf" }));
  if (last) { last.frame.remove(); URL.revokeObjectURL(last.url); }
  const frame = document.createElement("iframe");
  frame.title = "Printing";
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", width: "1px", height: "1px", right: "0", bottom: "0", border: "0", opacity: "0", pointerEvents: "none" });
  // It stays until the next one: the dialog reads from it for as long as it is open, and nothing says when it has closed.
  last = { frame, url };
  await new Promise<void>((done, failed) => {
    frame.addEventListener("load", () => done(), { once: true });
    window.setTimeout(() => failed(new Error("the browser did not open the file")), 20_000);
    frame.src = url;
    document.body.append(frame);
  });
  // Its viewer draws the first page a moment after it says it has loaded.
  await new Promise((r) => setTimeout(r, 300));
  frame.contentWindow?.focus();
  frame.contentWindow?.print();
}
