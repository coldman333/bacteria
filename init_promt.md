Build a browser game prototype using HTML, CSS, JS, and Canvas 2D.

Concept:
A single-celled organism lives inside a rectangular microscope-like arena. The player moves around, eats smaller safe organisms to grow, and must avoid larger hostile organisms. Bigger organisms can kill the player. As the player grows, movement becomes slower.

Entities:
- food particles,
- bacteria of different sizes,
- larger hostile organisms,
- viruses.

Special virus mechanic:
- Orange virus: infects player for 15 seconds. To survive, player must eat 150 safe biomass/items before timer ends. Conceptual penalty: -100 biomass debt.
- Red virus: infects player for 10 seconds. To survive, player must eat 300 safe biomass/items before timer ends. Conceptual penalty: -200 biomass debt.
- If timer reaches zero before cure target is met, player dies.
- While infected, player must have strong visual feedback and UI indicators for infection type, timer, and healing progress.

Requirements:
- Start screen, gameplay, game over screen.
- HUD with mass, score, survival time, infection status.
- Space = dash/impulse that costs some mass or energy.
- Organic biological look, subtle pulsing and wobbling, fluid-like background.
- No backend, no frameworks, no build step.
- Clean code and maintainable structure.
- First create MVP, then polish visuals and balance.

Additional instructions:
- Keep gameplay tuning values in one config object.
- Avoid overengineering.
- Prioritize playability and clarity.
- Test collision logic, infection logic, and restart flow.
- Make the result visually coherent even without external art assets.
- After coding, do one self-review pass and improve rough edges.
