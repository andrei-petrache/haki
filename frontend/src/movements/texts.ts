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
    barbellCurl: {
      primary: ['Biceps'],
      secondary: ['Forearms'],
      steps: [
        'Stand tall, the bar in an underhand grip, hands shoulder-width apart.',
        'Keep your elbows beside your body.',
        'Bend your elbows and bring the bar up toward your shoulders.',
        'Lower it slowly until your arms are straight.',
      ],
      mistake: 'The body swings to throw the bar up.',
    },
    frontSquat: {
      primary: ['Quadriceps', 'Glutes'],
      secondary: ['Lower back'],
      steps: [
        'The bar rests on the front of your shoulders, elbows high.',
        'Breathe in, brace your abdomen and sit down between your knees.',
        'Keep your chest up and your elbows high all the way.',
        'Push the floor away with your whole foot and stand up.',
      ],
      mistake: 'The elbows drop and the bar rolls forward.',
    },
    gobletSquat: {
      primary: ['Quadriceps', 'Glutes'],
      secondary: ['Hamstrings'],
      steps: [
        'Hold a dumbbell or a kettlebell upright against your chest with both hands.',
        'Feet a little wider than your hips, toes slightly out.',
        'Sit down between your knees with your chest up.',
        'Push through your whole foot and stand up.',
      ],
      mistake: 'The weight drifts away from the chest and the back rounds.',
    },
    airSquat: {
      primary: ['Quadriceps', 'Glutes'],
      secondary: ['Hamstrings'],
      steps: [
        'Feet shoulder-width apart, toes slightly out.',
        'Push your hips back and go down, arms rising in front for balance.',
        'Go as deep as you can with your heels on the floor.',
        'Stand up by pushing through your whole foot.',
      ],
      mistake: 'The heels lift or the knees cave in.',
    },
    romanian: {
      primary: ['Hamstrings', 'Glutes'],
      secondary: ['Lower back'],
      steps: [
        'Stand tall, the bar in front of your thighs, knees slightly bent.',
        'Push your hips back; the bar slides close to your legs.',
        'Stop when you feel the stretch behind your thighs, back flat.',
        'Drive your hips forward and stand up.',
      ],
      mistake: 'The back rounds, or the knees bend as in a squat.',
    },
    goodMorning: {
      primary: ['Hamstrings', 'Glutes'],
      secondary: ['Lower back'],
      steps: [
        'A light bar on your upper back, not on your neck, feet hip-width apart.',
        'Knees slightly bent, push your hips back and lean forward.',
        'Stop while your back is still flat.',
        'Drive your hips forward and stand up.',
      ],
      mistake: 'Too much weight, and the back rounds.',
    },
    hipThrust: {
      primary: ['Glutes'],
      secondary: ['Hamstrings'],
      steps: [
        'Upper back on the bench, the padded bar over your hips.',
        'Feet flat, so that your shins are upright at the top.',
        'Push through your heels and lift your hips level with your shoulders.',
        'Squeeze your glutes for a moment, then go down slowly.',
      ],
      mistake: 'The lower back arches at the top instead of the hips opening.',
    },
    dumbbellBench: {
      primary: ['Chest'],
      secondary: ['Triceps', 'Front shoulders'],
      steps: [
        'Lie on the bench, feet on the floor, a dumbbell in each hand above your chest.',
        'Pull your shoulder blades back and down.',
        'Lower the dumbbells beside your chest, elbows not flared all the way out.',
        'Press them up until your arms are straight.',
      ],
      mistake: 'The elbows flare straight out and the shoulders roll forward.',
    },
    dumbbellPress: {
      primary: ['Shoulders'],
      secondary: ['Triceps'],
      steps: [
        'Stand tall, the dumbbells at shoulder height.',
        'Brace your abdomen and glutes.',
        'Press the dumbbells up until your arms are straight.',
        'Lower them slowly back to your shoulders.',
      ],
      mistake: 'The lower back arches to help the press.',
    },
    dips: {
      primary: ['Triceps'],
      secondary: ['Chest', 'Front shoulders'],
      steps: [
        'Hold yourself on the bars with straight arms, shoulders down.',
        'Keep your body almost upright, elbows close.',
        'Go down until your upper arms are about level with the floor.',
        'Push up until your arms are straight.',
      ],
      mistake: 'Going too deep, with the shoulders up by the ears.',
    },
    frontRaise: {
      primary: ['Front shoulders'],
      secondary: [],
      steps: [
        'Stand tall, the dumbbells in front of your thighs.',
        'Arms almost straight, abdomen braced.',
        'Raise the dumbbells in front of you to shoulder height.',
        'Lower them slowly.',
      ],
      mistake: 'The body swings to lift the weight.',
    },
    pushdown: {
      primary: ['Triceps'],
      secondary: ['Forearms'],
      steps: [
        'Face the cable, the bar in an overhand grip at chest height.',
        'Elbows beside your body, torso leaning slightly forward.',
        'Push the bar down until your arms are straight.',
        'Let it come up slowly; the elbows stay where they are.',
      ],
      mistake: 'The elbows move forward and the shoulders do the work.',
    },
    latPulldown: {
      primary: ['Lats'],
      secondary: ['Biceps', 'Rear shoulders'],
      steps: [
        'Set the thigh pad to your height, then stand to take the bar.',
        'Sit down with it, thighs under the pad, arms straight, chest up.',
        'Pull your elbows down until the bar reaches your upper chest.',
        'Let it rise slowly until your arms are straight again.',
      ],
      mistake: 'Swinging back to move the weight.',
    },
    straightArmPulldown: {
      primary: ['Lats'],
      secondary: ['Triceps'],
      steps: [
        'Face the cable a step away, your torso leaning slightly forward.',
        'Take the bar with your arms almost straight.',
        'Press it down in an arc to your thighs.',
        'Return slowly until you feel your lats stretch.',
      ],
      mistake: 'Bending your elbows, which turns it into a triceps exercise.',
    },
    seatedRow: {
      primary: ['Back'],
      secondary: ['Biceps', 'Rear shoulders'],
      steps: [
        'Sit with your feet on the plate, your knees slightly bent.',
        'Back straight, arms reaching for the handle.',
        'Pull the handle to your belly, your elbows close to your body.',
        'Reach forward again slowly, without rounding your back.',
      ],
      mistake: 'Rocking your torso back and forth.',
    },
    inclineBench: {
      primary: ['Upper chest'],
      secondary: ['Shoulders', 'Triceps'],
      steps: [
        'Set the bench to about 30 to 45 degrees, your feet flat.',
        'Shoulder blades together, the bar over your shoulders.',
        'Lower it under control to your upper chest.',
        'Press up until your arms are straight.',
      ],
      mistake: 'A bench set too steep: the shoulders take over.',
    },
    inclineDumbbell: {
      primary: ['Upper chest'],
      secondary: ['Shoulders', 'Triceps'],
      steps: [
        'Set the bench to about 30 to 45 degrees, your feet flat.',
        'The dumbbells over your shoulders, your arms straight.',
        'Lower them beside your upper chest.',
        'Press up until your arms are straight.',
      ],
      mistake: 'Letting the dumbbells drop fast at the bottom.',
    },
    skullcrusher: {
      primary: ['Triceps'],
      secondary: ['Forearms'],
      steps: [
        'Lie on the bench, the bar over your shoulders, your arms straight.',
        'Tilt your upper arms slightly toward your head.',
        'Bend only your elbows until the bar is near your forehead.',
        'Straighten your arms, your elbows still.',
      ],
      mistake: 'Elbows drifting apart.',
    },
    overheadExtension: {
      primary: ['Triceps'],
      secondary: [],
      steps: [
        'Stand tall and hold one dumbbell overhead with both hands.',
        'Keep your upper arms beside your head.',
        'Lower the dumbbell behind your head, bending only your elbows.',
        'Straighten your arms without arching your back.',
      ],
      mistake: 'Arching your lower back.',
    },
    hammerCurl: {
      primary: ['Biceps'],
      secondary: ['Forearms'],
      steps: [
        'Stand tall, a dumbbell in each hand, your palms facing each other.',
        'Keep your elbows beside your body.',
        'Lift the dumbbells without turning your wrists.',
        'Lower them slowly until your arms are straight.',
      ],
      mistake: 'Swinging your torso to lift the weight.',
    },
    legExtension: {
      primary: ['Quads'],
      secondary: [],
      steps: [
        'Sit with your back on the pad, your knees at the edge of the seat.',
        'The roller rests on the front of your ankles.',
        'Straighten your knees until your legs are level.',
        'Lower the weight slowly.',
      ],
      mistake: 'Kicking the weight up and letting it drop.',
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
    barbellCurl: {
      primary: ['Biceps'],
      secondary: ['Antebraț'],
      steps: [
        'Stai drept, cu bara în priză supinată, mâinile la lățimea umerilor.',
        'Ține coatele lângă corp.',
        'Îndoaie coatele și adu bara spre umeri.',
        'Coboar-o încet, până când brațele sunt întinse.',
      ],
      mistake: 'Corpul se balansează ca să arunce bara în sus.',
    },
    frontSquat: {
      primary: ['Cvadriceps', 'Fesieri'],
      secondary: ['Zona lombară'],
      steps: [
        'Bara stă pe partea din față a umerilor, cu coatele sus.',
        'Inspiră, încordează abdomenul și coboară între genunchi.',
        'Ține pieptul sus și coatele ridicate tot timpul.',
        'Împinge podeaua cu toată talpa și ridică-te.',
      ],
      mistake: 'Coatele cad și bara alunecă în față.',
    },
    gobletSquat: {
      primary: ['Cvadriceps', 'Fesieri'],
      secondary: ['Femurali'],
      steps: [
        'Ține o ganteră sau un kettlebell în poziție verticală, lipit de piept, cu ambele mâini.',
        'Tălpile puțin mai depărtate decât șoldurile, vârfurile ușor în afară.',
        'Coboară între genunchi, cu pieptul sus.',
        'Împinge cu toată talpa și ridică-te.',
      ],
      mistake: 'Greutatea se depărtează de piept și spatele se rotunjește.',
    },
    airSquat: {
      primary: ['Cvadriceps', 'Fesieri'],
      secondary: ['Femurali'],
      steps: [
        'Tălpile la lățimea umerilor, vârfurile ușor în afară.',
        'Împinge șoldurile în spate și coboară, cu brațele în față pentru echilibru.',
        'Coboară cât poți cu călcâiele pe podea.',
        'Ridică-te împingând cu toată talpa.',
      ],
      mistake: 'Călcâiele se ridică sau genunchii cad spre interior.',
    },
    romanian: {
      primary: ['Femurali', 'Fesieri'],
      secondary: ['Zona lombară'],
      steps: [
        'Stai drept, cu bara în fața coapselor și genunchii ușor îndoiți.',
        'Împinge șoldurile în spate; bara coboară aproape de picioare.',
        'Oprește-te când simți întinderea în spatele coapselor, cu spatele drept.',
        'Împinge șoldurile în față și ridică-te.',
      ],
      mistake: 'Spatele se rotunjește sau genunchii se îndoaie ca la genuflexiune.',
    },
    goodMorning: {
      primary: ['Femurali', 'Fesieri'],
      secondary: ['Zona lombară'],
      steps: [
        'O bară ușoară pe trapez, nu pe gât, tălpile la lățimea șoldurilor.',
        'Cu genunchii ușor îndoiți, împinge șoldurile în spate și apleacă-te.',
        'Oprește-te cât timp spatele e încă drept.',
        'Împinge șoldurile în față și ridică-te.',
      ],
      mistake: 'Prea multă greutate, iar spatele se rotunjește.',
    },
    hipThrust: {
      primary: ['Fesieri'],
      secondary: ['Femurali'],
      steps: [
        'Partea de sus a spatelui pe bancă, bara cu protecție peste șolduri.',
        'Tălpile pe podea, astfel încât gambele să fie verticale sus.',
        'Împinge în călcâie și ridică șoldurile la nivelul umerilor.',
        'Strânge fesierii o clipă, apoi coboară încet.',
      ],
      mistake: 'Se arcuiește zona lombară în loc să se deschidă șoldurile.',
    },
    dumbbellBench: {
      primary: ['Piept'],
      secondary: ['Triceps', 'Deltoid anterior'],
      steps: [
        'Întinde-te pe bancă, cu tălpile pe podea și ganterele deasupra pieptului.',
        'Trage omoplații în spate și în jos.',
        'Coboară ganterele pe lângă piept, fără să duci coatele complet în lateral.',
        'Împinge-le în sus până când brațele sunt întinse.',
      ],
      mistake: 'Coatele merg drept în lateral și umerii vin în față.',
    },
    dumbbellPress: {
      primary: ['Umeri'],
      secondary: ['Triceps'],
      steps: [
        'Stai drept, cu ganterele la înălțimea umerilor.',
        'Încordează abdomenul și fesierii.',
        'Împinge ganterele în sus până când brațele sunt întinse.',
        'Coboară-le încet înapoi la umeri.',
      ],
      mistake: 'Zona lombară se arcuiește ca să ajute împinsul.',
    },
    dips: {
      primary: ['Triceps'],
      secondary: ['Piept', 'Deltoid anterior'],
      steps: [
        'Sprijină-te pe bare cu brațele întinse și umerii coborâți.',
        'Ține corpul aproape vertical și coatele apropiate.',
        'Coboară până când brațele sunt cam paralele cu podeaua.',
        'Împinge-te în sus până când brațele sunt întinse.',
      ],
      mistake: 'Cobori prea mult, cu umerii ridicați spre urechi.',
    },
    frontRaise: {
      primary: ['Deltoid anterior'],
      secondary: [],
      steps: [
        'Stai drept, cu ganterele în fața coapselor.',
        'Brațele aproape întinse, abdomenul încordat.',
        'Ridică ganterele în față până la înălțimea umerilor.',
        'Coboară-le încet.',
      ],
      mistake: 'Corpul se balansează ca să ridice greutatea.',
    },
    pushdown: {
      primary: ['Triceps'],
      secondary: ['Antebraț'],
      steps: [
        'Stai cu fața la scripete, bara în priză pronată, la înălțimea pieptului.',
        'Coatele lângă corp, trunchiul puțin aplecat în față.',
        'Împinge bara în jos până când brațele sunt întinse.',
        'Las-o să urce încet; coatele rămân pe loc.',
      ],
      mistake: 'Coatele pleacă în față și lucrează umerii.',
    },
    latPulldown: {
      primary: ['Dorsali'],
      secondary: ['Biceps', 'Umeri, partea din spate'],
      steps: [
        'Reglează perna pentru coapse, apoi prinde bara stând în picioare.',
        'Așază-te cu ea, coapsele sub pernă, brațele întinse, pieptul sus.',
        'Trage coatele în jos până când bara ajunge la partea de sus a pieptului.',
        'Las-o să urce încet până când brațele sunt din nou întinse.',
      ],
      mistake: 'Să te lași pe spate ca să miști greutatea.',
    },
    straightArmPulldown: {
      primary: ['Dorsali'],
      secondary: ['Triceps'],
      steps: [
        'Stai cu fața la scripete, la un pas distanță, trunchiul puțin aplecat în față.',
        'Prinde bara cu brațele aproape întinse.',
        'Împinge-o în jos, în arc, până la coapse.',
        'Revino încet până simți că se întind dorsalii.',
      ],
      mistake: 'Să îndoi coatele: atunci lucrează tricepsul.',
    },
    seatedRow: {
      primary: ['Spate'],
      secondary: ['Biceps', 'Umeri, partea din spate'],
      steps: [
        'Așază-te cu tălpile pe suport, genunchii puțin îndoiți.',
        'Spatele drept, brațele întinse spre mâner.',
        'Trage mânerul spre abdomen, cu coatele aproape de corp.',
        'Întinde brațele încet, fără să rotunjești spatele.',
      ],
      mistake: 'Să legeni trunchiul înainte și înapoi.',
    },
    inclineBench: {
      primary: ['Piept, partea de sus'],
      secondary: ['Umeri', 'Triceps'],
      steps: [
        'Reglează banca la aproximativ 30-45 de grade și ține tălpile pe podea.',
        'Omoplații strânși, bara deasupra umerilor.',
        'Coboar-o controlat la partea de sus a pieptului.',
        'Împinge până când brațele sunt întinse.',
      ],
      mistake: 'Banca prea înclinată: umerii preiau efortul.',
    },
    inclineDumbbell: {
      primary: ['Piept, partea de sus'],
      secondary: ['Umeri', 'Triceps'],
      steps: [
        'Reglează banca la aproximativ 30-45 de grade și ține tălpile pe podea.',
        'Ganterele deasupra umerilor, brațele întinse.',
        'Coboară-le lângă partea de sus a pieptului.',
        'Împinge până când brațele sunt întinse.',
      ],
      mistake: 'Să lași ganterele să cadă repede jos.',
    },
    skullcrusher: {
      primary: ['Triceps'],
      secondary: ['Antebraț'],
      steps: [
        'Întinde-te pe bancă, bara deasupra umerilor, brațele întinse.',
        'Înclină puțin brațele spre cap.',
        'Îndoaie doar coatele până când bara ajunge aproape de frunte.',
        'Întinde brațele, cu coatele nemișcate.',
      ],
      mistake: 'Coatele care se depărtează.',
    },
    overheadExtension: {
      primary: ['Triceps'],
      secondary: [],
      steps: [
        'Stai drept și ține o ganteră deasupra capului cu ambele mâini.',
        'Păstrează brațele lângă cap.',
        'Coboară gantera în spatele capului, îndoind doar coatele.',
        'Întinde brațele fără să arcuiești spatele.',
      ],
      mistake: 'Să arcuiești zona lombară.',
    },
    hammerCurl: {
      primary: ['Biceps'],
      secondary: ['Antebraț'],
      steps: [
        'Stai drept, cu câte o ganteră în fiecare mână, palmele față în față.',
        'Ține coatele lângă corp.',
        'Ridică ganterele fără să rotești încheieturile.',
        'Coboară-le încet până când brațele sunt întinse.',
      ],
      mistake: 'Să legeni trunchiul ca să ridici greutatea.',
    },
    legExtension: {
      primary: ['Cvadricepși'],
      secondary: [],
      steps: [
        'Așază-te cu spatele pe spătar, genunchii la marginea scaunului.',
        'Rola stă pe partea din față a gleznelor.',
        'Întinde genunchii până când picioarele sunt drepte.',
        'Coboară greutatea încet.',
      ],
      mistake: 'Să arunci greutatea în sus și s-o lași să cadă.',
    },
  },
}
