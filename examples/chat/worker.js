import { Lfm3 } from "lfm3-webgpu";

let lfm;

self.onmessage = async ({ data: { load, messages } }) => {
  try {
    if (load) {
      lfm = await Lfm3.load({
        onProgress: (progress) => postMessage({ progress }),
      });
      postMessage({ ready: true });
      return;
    }
    let answer;
    for await (answer of lfm.chat(messages)) postMessage({ answer });
    postMessage({ done: answer });
  } catch (error) {
    postMessage({ error: error.message });
  }
};
