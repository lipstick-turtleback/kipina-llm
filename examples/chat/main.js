// The page. LFM3 itself is in worker.js, so that the page never freezes.
import { findProblem } from "lfm3-webgpu/support";

const status = document.querySelector("#status");
const load = document.querySelector("#load");
const chat = document.querySelector("#chat");
const form = document.querySelector("form");
const [question, send] = form.elements;

const worker = new Worker(new URL("worker.js", import.meta.url), {
  type: "module",
});
const messages = [{ role: "system", content: "Answer briefly and kindly." }];
let shown; // Where the answer goes.

const show = (role, text) => {
  const p = document.createElement("p");
  p.className = role;
  p.textContent = text;
  chat.append(p);
  return p;
};

worker.onmessage = ({ data }) => {
  if (data.progress) {
    const { loaded, total } = data.progress;
    status.textContent = `Getting LFM3: ${Math.floor((loaded / total) * 100)}%`;
  } else if (data.ready) {
    status.textContent = "LFM3 is ready.";
    form.hidden = false;
    question.focus();
  } else if (data.answer) shown.textContent = data.answer.content;
  else if (data.done) {
    messages.push(data.done);
    send.disabled = false;
  } else if (data.error) {
    status.textContent = `It did not work: ${data.error}`;
    send.disabled = false;
  }
};

form.onsubmit = (event) => {
  event.preventDefault();
  messages.push({ role: "user", content: question.value });
  show("user", question.value);
  shown = show("assistant", "…");
  question.value = "";
  send.disabled = true;
  worker.postMessage({ messages });
};

load.onclick = () => {
  load.hidden = true;
  worker.postMessage({ load: true });
};

const problem = await findProblem();
status.textContent = problem
  ? `LFM3 can’t run here: ${problem}`
  : "LFM3 can run here. It is downloaded once and kept in this browser.";
load.hidden = Boolean(problem);
