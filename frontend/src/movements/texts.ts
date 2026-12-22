/**
 * How to do each drawn movement, in the app's two languages. Kept beside the
 * drawings rather than in the dictionaries: they load only when one opens.
 */
import type { Locale } from '../i18n/i18n'
import type { MovementId } from './names'

export type MovementText = {
  primary: string[]
  secondary: string[]
  steps: string[]
  mistake: string
}

export const TEXTS: Record<Locale, Record<MovementId, MovementText>> = {
  en: {
    squat: {
      primary: ['Quadriceps', 'Glutes'],
      secondary: ['Hamstrings', 'Lower back'],
      steps: [
        'Feet shoulder-width apart, the bar on your upper back, not on your neck.',
        'Breathe in, brace your abdomen and go down by pushing your hips back.',
        'Go until your thighs are at least level with the floor.',
        'Push the floor away with your whole foot and stand up.',
      ],
      mistake: 'The knees cave in, or the heels come off the floor.',
    },
    deadlift: {
      primary: ['Glutes', 'Hamstrings'],
      secondary: ['Back', 'Quadriceps'],
      steps: [
        'The bar is over the middle of your feet, almost touching your shins.',
        'Grip the bar, straighten your arms and flatten your back.',
        'Push the floor away and keep the bar close to your legs.',
        'At the top stand straight, without leaning back.',
      ],
      mistake: 'The back rounds as the bar leaves the floor.',
    },
    bench: {
      primary: ['Chest'],
      secondary: ['Triceps', 'Shoulders'],
      steps: [
        'Feet on the floor, shoulder blades squeezed together on the bench.',
        'Lower the bar under control until it touches your chest.',
        'Keep your elbows at about 45 degrees to your body.',
        'Press up until the bar is above your shoulders.',
      ],
      mistake: 'The elbows flare out to 90 degrees, which strains the shoulders.',
    },
    row: {
      primary: ['Back'],
      secondary: ['Biceps', 'Rear shoulders'],
      steps: [
        'Bend your knees a little and lean forward with a straight back.',
        'Pull the bar toward your navel.',
        'Drive your elbows back and squeeze your shoulder blades.',
        'Lower the bar slowly until your arms are straight.',
      ],
      mistake: 'The body swings up on every repetition to help the bar.',
    },
    press: {
      primary: ['Shoulders'],
      secondary: ['Triceps'],
      steps: [
        'Start with the bar at your collarbones.',
        'Brace your abdomen and glutes.',
        'Press straight up, and pull your chin back a little to let the bar pass.',
        'At the top the bar is over the middle of your feet.',
      ],
      mistake: 'The lower back arches a lot when the weight is too heavy.',
    },
    pullup: {
      primary: ['Back'],
      secondary: ['Biceps'],
      steps: [
        'Hang with straight arms and active shoulders.',
        'Pull your elbows down toward your ribs.',
        'Rise until your chin is over the bar.',
        'Lower yourself under control, all the way.',
      ],
      mistake: 'Swinging the legs, and coming down only halfway.',
    },
    pushup: {
      primary: ['Chest'],
      secondary: ['Triceps', 'Shoulders'],
      steps: [
        'Hands under your shoulders, body straight from head to heels.',
        'Go down until your chest almost touches the floor.',
        'Your elbows point back at an angle.',
        'Push the floor away without letting your hips drop.',
      ],
      mistake: 'The hips sag, or the head hangs toward the floor.',
    },
    curl: {
      primary: ['Biceps'],
      secondary: ['Forearms'],
      steps: [
        'Stand straight with your arms down by your sides.',
        'Keep your elbows close to your body.',
        'Lift the dumbbells without swinging.',
        'Lower them twice as slowly as you lifted them.',
      ],
      mistake: 'The elbows drift forward and the back helps with a swing.',
    },
  },
  ro: {
    squat: {
      primary: ['Cvadriceps', 'Fesieri'],
      secondary: ['Femurali', 'Zona lombară'],
      steps: [
        'Tălpile la lățimea umerilor, bara pe trapez, nu pe gât.',
        'Trage aer, încordează abdomenul și coboară împingând șoldul în spate.',
        'Coapsele ajung cel puțin paralele cu podeaua.',
        'Împinge podeaua cu toată talpa și urcă.',
      ],
      mistake: 'Genunchii cad spre interior sau călcâiele se ridică.',
    },
    deadlift: {
      primary: ['Fesieri', 'Femurali'],
      secondary: ['Spate', 'Cvadriceps'],
      steps: [
        'Bara e deasupra mijlocului tălpii, aproape lipită de tibie.',
        'Prinde bara, întinde brațele și îndreaptă spatele.',
        'Împinge podeaua și ține bara aproape de picioare.',
        'Sus, stai drept, fără să te lași pe spate.',
      ],
      mistake: 'Spatele se rotunjește când pleacă bara de jos.',
    },
    bench: {
      primary: ['Piept'],
      secondary: ['Triceps', 'Umeri'],
      steps: [
        'Tălpile pe podea, omoplații strânși pe bancă.',
        'Coboară bara controlat, până atinge pieptul.',
        'Coatele stau la vreo 45 de grade față de trunchi.',
        'Împinge în sus, până deasupra umerilor.',
      ],
      mistake: 'Coatele deschise la 90 de grade, care încarcă umerii.',
    },
    row: {
      primary: ['Spate'],
      secondary: ['Biceps', 'Deltoid posterior'],
      steps: [
        'Îndoaie puțin genunchii și apleacă trunchiul, cu spatele drept.',
        'Trage bara spre buric.',
        'Du coatele în spate și strânge omoplații.',
        'Coboară bara încet, până se întind brațele.',
      ],
      mistake: 'Trunchiul se ridică la fiecare repetare, ca să ajute bara.',
    },
    press: {
      primary: ['Umeri'],
      secondary: ['Triceps'],
      steps: [
        'Bara pornește de la nivelul claviculelor.',
        'Încordează abdomenul și fesierii.',
        'Împinge drept în sus și trage puțin bărbia, ca să treacă bara.',
        'Sus, bara e deasupra mijlocului tălpii.',
      ],
      mistake: 'Spatele se arcuiește mult când greutatea e prea mare.',
    },
    pullup: {
      primary: ['Spate'],
      secondary: ['Biceps'],
      steps: [
        'Atârnă cu brațele întinse și umerii activi.',
        'Trage coatele în jos, spre coaste.',
        'Urcă până trece bărbia de bară.',
        'Coboară controlat, până la capăt.',
      ],
      mistake: 'Balansul din picioare și coborârea doar pe jumătate.',
    },
    pushup: {
      primary: ['Piept'],
      secondary: ['Triceps', 'Umeri'],
      steps: [
        'Palmele sub umeri, corpul drept de la cap la călcâie.',
        'Coboară până pieptul aproape atinge podeaua.',
        'Coatele merg oblic spre spate.',
        'Împinge podeaua, fără să lași șoldul în jos.',
      ],
      mistake: 'Șoldul cade sau capul se lasă spre podea.',
    },
    curl: {
      primary: ['Biceps'],
      secondary: ['Antebraț'],
      steps: [
        'Stai drept, cu brațele întinse pe lângă corp.',
        'Ține coatele lipite de trunchi.',
        'Ridică ganterele fără avânt.',
        'Coboară de două ori mai încet decât ai urcat.',
      ],
      mistake: 'Coatele merg în față și spatele ajută cu avânt.',
    },
  },
}
