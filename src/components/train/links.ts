// Dependency-free link helpers, safe to import from any component.

/** Read-only preview of a workout template, with a Start button. */
export const templatePreviewHref = (templateId: string) => `/train/preview/${templateId}`;

/** The template editor. */
export const templateEditHref = (templateId: string) => `/train/templates/${templateId}`;

/** YouTube search for a short form video of an exercise. */
export const watchHowHref = (exerciseName: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exerciseName} exercise form technique`)}`;
