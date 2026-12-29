# Decisions

Newest last. Each entry gives the decision, the reason, and when to look at it again.

1. **Two independent products.** The extension and the skill share a JSON format, not code. Either works alone.
2. **Six packages.** The original plan listed about twelve. Impact, drift, review, and onboarding all work on the same graph, so they live in `architecture-engine`. Split one out if something else needs it alone.
3. **TypeScript pinned to 6.0.3.** Version 7 removes the compiler API used for parsing. Revisit when a replacement API is stable.
4. **Syntax only, no type checker.** Much faster and works without installed dependencies. Dynamic dispatch is missed, and unresolved items are listed as unknowns.
5. **Tree-sitter postponed.** It adds nothing for the languages supported now. Add it with Python.
6. **A worker thread for heavy work.** Keeps VS Code responsive, and ending the thread is a cancel that always works.
7. **One scene for all exports.** Fixing a drawing fixes every format. PowerPoint uses native shapes up to 60 components, then an image.
8. **Preview, then send by id.** The page never holds a prompt it could alter. The preview and the request are built by the same function.
9. **AI settings are user-level.** A cloned repository must not choose where code goes.
10. **No default model except for Claude.** Other providers' model names change often, and a wrong guess fails confusingly. Users pick from the provider's list.
11. **AI output is never "detected".** Confidence is capped at 0.8.
12. **GIF only for sequences.** They have an order to play. Animating other diagrams would only be decoration.
13. **Drawings are capped at 220 components and 300 links.** Beyond that they are unreadable and layout takes minutes. The strongest links are kept, and the number left out is shown.
14. **The system overview omits links inside a layer.** With them it was too tall to read. The module view has them.
15. **Provider addresses are always set explicitly.** The SDKs otherwise read environment variables, and a request could go somewhere other than the previewed destination.
16. **MIT license.** A default the product owner should confirm before publishing.
17. **The engine is several files, not one.** Windows antivirus checked a new 7 MB engine for about 15 seconds before its first use. TypeScript, ELK, and the export libraries are now separate files that are checked side by side.
18. **A style is data, not code.** Each of the six styles is one entry in `theme.ts`, and the page and all exports draw from it. A new style needs no new drawing code unless it needs a new body shape.
19. **Our own symbols, not vendor logos.** Cloud and database logos are trademarks with their own rules. Generic symbols are also easier to recolour.
20. **Edits sit on top of the analysis.** They are stored by component id and applied after each scan, so a new scan keeps them and the model stays a record of the code. Added components are marked as added by the user, not found in code.
21. **Edits are saved whole, not merged.** Undo is then just saving the previous set.
22. **Icon and card styles keep separate positions.** Their components differ in size, so one arrangement would overlap in the other. Entity diagrams look the same in both and share one.
23. **Hand-made drawings are separate from diagrams of the code.** A drawing says what someone means; a diagram of the code says what was found. "Start from my project" makes a copy, and nothing flows back.
24. **The text and the drawing are one thing.** Only the drawing is stored, and its text is written from it. Two stored copies would drift apart. The cost is that comments and blank lines in the text are not kept.
25. **Automatic layout stops once something is moved by hand.** New parts are then fitted in around it. "Tidy up" hands control back.
26. **The board is our own SVG canvas, not React Flow.** Drawing tools, typing on the page, and arrows that end anywhere would have meant working against it. It draws the same shape list as every export.
27. **Drawings live in workspace storage.** Nothing is written into the project without being asked for. Revisit if people want to keep them in Git.
