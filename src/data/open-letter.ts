import { frontmatter, rawContent } from "../content/letters/open-letter.md";

export const openLetter = {
  title: frontmatter.title,
  author: frontmatter.author,
  text: rawContent(),
};
