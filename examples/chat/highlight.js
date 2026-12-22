// A few colours for the demo. Return plain text spans, including whitespace.
// An unfinished string or comment is normal while the answer is streaming.
const js = new Set(
  "async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof let new of return static switch this throw try typeof var void while yield".split(
    " ",
  ),
);
const py = new Set(
  "and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield".split(
    " ",
  ),
);
const literals = new Set([
  "true",
  "false",
  "null",
  "undefined",
  "True",
  "False",
  "None",
]);

const javascript =
  /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|`(?:\\[\s\S]|[^`\\])*`?/gu;
const python = /#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)/gu;
const common =
  /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|[\w$]+/gu;
const pattern = (extra) => new RegExp(`${extra.source}|${common.source}`, "gu");
const languages = new Map([
  ["js", [pattern(javascript), js]],
  ["py", [pattern(python), py]],
  ["json", [common, new Set()]],
]);
languages.set("javascript", languages.get("js"));
languages.set("python", languages.get("py"));

export function highlight(text, language = "") {
  const rules = languages.get(language.toLowerCase());
  if (!rules) return [{ text }];
  const [tokens, keywords] = rules;
  const spans = [];
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const word = match[0];
    const end = match.index + word.length;
    let kind;
    if (word.startsWith("/") || word.startsWith("#")) kind = "comment";
    else if (/^["'`]/u.test(word))
      kind = /^\s*:/u.test(text.slice(end)) ? "key" : "string";
    else if (keywords.has(word)) kind = "keyword";
    else if (literals.has(word) || /^\d/u.test(word)) kind = "value";
    else continue;
    if (match.index > start)
      spans.push({ text: text.slice(start, match.index) });
    spans.push({ text: word, kind });
    start = end;
  }
  if (start < text.length) spans.push({ text: text.slice(start) });
  return spans;
}
