import { lazyModule } from '../lazy-module.ts';

/** The lazy predator chunk (`./predators-ui.ts`): `use(want)` fetches it the first time `want` is true. */
export const predatorUi = lazyModule(() => import('./predators-ui.ts'));
