// The same catalog drives the native menu, the in-window picker and persisted settings.
export const themes = Object.freeze([
  { id: "light", name: "Light" },
  { id: "cursor", name: "Cursor Style" },
  { id: "claudette", name: "Claudette" },
  { id: "esther", name: "Esther Paper" },
  { id: "github", name: "GitHub" },
  { id: "newsprint", name: "Newsprint" },
  { id: "whitey", name: "Whitey" },
  { id: "vue", name: "Vue" },
  { id: "lapis", name: "Lapis" },
]);

export const themeId = (id) =>
  themes.some((theme) => theme.id === id) ? id : "light";
