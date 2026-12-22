const explain = [
  "Explain why sunsets are red",
  "How do bees navigate?",
  "Why does ice float?",
  "How do rainbows form?",
  "Why do cats purr?",
  "How do planes fly?",
  "Why do stars twinkle?",
  "How does a compass work?",
  "Why is the ocean salty?",
  "What causes the tides?",
];

const write = [
  "Write a haiku about snow",
  "Tell a story in six words",
  "Write a postcard from Mars",
  "Invent a riddle about time",
  "Write a limerick about tea",
  "Name a tiny bookshop",
  "Write a ghost story in 50 words",
  "Imagine a city in the clouds",
  "Write a lullaby for a robot",
  "Describe rain without sound",
];

const code = [
  "List five cities as JSON",
  "Model a playlist in JSON",
  "List three planets as JSON",
  "Create a JSON menu for a café",
  "Roll two dice in Python",
  "Count vowels in Python",
  "Draw a star in Python",
  "Shuffle cards in JavaScript",
  "Remove duplicates in JS",
  "Write a JS countdown timer",
];

export function pickIdeas(previous = [], random = Math.random) {
  return [explain, write, code].map((pool, i) => {
    const choices = pool.filter((idea) => idea !== previous[i]);
    return choices[Math.floor(random() * choices.length)];
  });
}
