import { addMessages } from '../i18n/index.ts';
import { predatorsEn } from '../i18n/predators-en.ts';
import { predatorsSk } from '../i18n/predators-sk.ts';

/**
 * The predator UI that is not needed until predators are on (a separate chunk): the kind picker,
 * the Predators section of the colony panel, the animal card text, the field-guide notes and their
 * en/sk texts. Importing it registers the texts, so a caller that holds the module can render at
 * once. In a build without predators nothing asks for it and it is never fetched.
 */
export { PredatorPicker } from './predator-picker.tsx';
export { PredatorSection } from './predator-section.tsx';
export { PredatorGuide } from './guide.tsx';
export { animalView } from './animal-view.ts';

addMessages({ en: predatorsEn, sk: predatorsSk });
