/**
 * Does a text give away where a customer lives? For pictures and the history, which would rather hide
 * too much: one distinctive word of the address is enough. A town, area or state alone is not.
 */
import { plainText } from '@/lib/admin-actions/orders';

const list = (words: string) => new Set(words.trim().split(/\s+/));

/** One spelling for each word that people shorten. */
const SHORT_FORMS: Record<string, string> = {
  rd: 'road', st: 'street', str: 'street', ave: 'avenue', av: 'avenue', cres: 'crescent',
  cl: 'close', dr: 'drive', ln: 'lane', blvd: 'boulevard', expy: 'expressway', est: 'estate',
  apt: 'apartment', opp: 'opposite', rm: 'room', blk: 'block',
};
/** Words that end the name of a street or a building. */
const PLACE_TYPES = list(`
  road street avenue crescent close drive lane boulevard expressway estate way court house plaza mall
  tower towers building complex gardens terrace highway junction roundabout layout quarters hostel hall
  galleria hotel lodge villa villas mansion market village park centre center church mosque school
  college hospital clinic bank station bridge gate
`);
/** Words that stand with the number of a door. */
const UNIT_TYPES = list('flat block plot room floor suite shop unit apartment number');
/** An address may describe the place instead of numbering it. */
const NEARBY = list('opposite behind beside near off after before');

/** States, large towns and well-known areas. They say as little as the end of an address does. */
const TOWNS = list(`
  abia adamawa akwa ibom anambra bauchi bayelsa benue borno cross river rivers delta ebonyi edo ekiti
  enugu gombe imo jigawa kaduna kano katsina kebbi kogi kwara lagos nasarawa niger ogun ondo osun oyo
  plateau sokoto taraba yobe zamfara abuja nigeria aba abakaliki abeokuta ado akure asaba awka benin
  calabar damaturu dutse festac gusau gwagwalada garki maitama wuse asokoro ibadan ife ijebu ikeja
  ikorodu ikoyi ilorin jalingo jos lafia lekki ajah epe badagry surulere yaba mushin oshodi agege
  apapa maryland gbagada ogba magodo ojota ketu ilesa lokoja maiduguri makurdi minna nnewi nsukka
  ogbomosho onitsha osogbo owerri port harcourt sagamu umuahia uyo warri yenagoa yola zaria
`);

/** Words of four letters or more that ordinary notes hold, and that also stand in addresses. */
const COMMON_WORDS = list(`
  able about above across address again against ahead airport alive almost along already also always
  among another answer anyone anything area arrive arrived arrives arriving around away back badge
  balance beautiful became because been beige being below best better between birthday black blue body
  book both bottom boxes bring brown business busy call called calls cannot care careful carrier cash
  central change changed charge check checked child children choose city clean clear clothes coat
  collect collected colour color come comes coming complete confirm confirmed contact corner correct
  cost cotton could country courier cream custom customer daily damaged dark date dates daughter days
  dear delay delayed deliver delivered delivery denim desk details different discount done door down
  dress driver during each early east eastern easy eight either email empty enjoy enough error estimate
  estimated even evening event every everything exchange expect expected express extended extra fabric
  family fashion fast father feel fifth fine first fit five folded follow found four fourth free freedom
  fresh friday friend friends from front full garden gave general gift give given glad goes gold golden
  gone good goods grand gray great green grey ground group grove half hand handed hands happen happy have
  heavy hello help here high hill hold holiday home hoodie hope hour hours however inside into island
  issue item items jacket jeans jorts july june just keep kept kind king knock know label large last late
  later leave left length less letter light like line linen linox list little local long look lost love
  main make many march matter medium meet message middle might missing monday money month months more
  morning most mother move moved much must name near need needed never next nice night nine none noon
  north northern note nothing notice nylon october office okay olive once only open orange order ordered
  orders other outside over pack package packed paid pair palm paper parcel part past payment peace
  person phase phone pick picked piece pieces pink place please point post prepare prepared preparing
  present pressed price print problem product purple quality queen question quick quiet rain ready really
  reason receive received record refund regards remain replace reply request restock return returned ride
  rider right rose round royal safe sale same saturday save saved second security seen send sending sent
  service seven shall shirt shirts shoe shoes short should show side sign signed silk silver since
  single size sizes slightly small some someone soon sorry south southern special spoke square stage
  staff standard start state stay still stitching stock stop store studio such sunday sure swap system
  tailor take taken team tell than thank thanks that their them then there these they thing third this
  those three through thursday time times today together told tomorrow tonight took total track tracking
  tracksuit traffic transit trousers tuesday turn twice under union unity until update updated upon urgent
  very victory visit wait waiting waits want warm wash watch water wear weather wednesday week weekend
  weeks welcome well went were west western what when where which while white whole will window winter
  with within without word work working world would wrap wrapped wrong year yellow yesterday your yours
  zone
`);

const isNumber = (word: string) => /^\p{N}/u.test(word);
/** Longer numbers are postal codes, which stand beside a town. */
const isHouseNumber = (word: string) => /^\p{N}{1,4}\p{L}?$/u.test(word);

/** Words without case, accents or punctuation. "No. 12" is the same as "12". */
const plainWords = (text: string): string[] =>
  plainText(text)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => SHORT_FORMS[word] ?? word)
    .filter((word, i, all) => !(/^(?:no|number)$/.test(word) && isNumber(all[i + 1] ?? '')));

/** Without spaces, so that "MarinaRoad" and "Marina Road" are the same. */
export const joinWords = (text: string) => plainWords(text).join('');

/** The parts of an address: by comma or line, and after the name of each street or building. */
function partsOf(address: string): string[][] {
  const parts: string[][] = [];
  let part: string[] = [];
  const end = () => {
    if (part.length > 0) parts.push(part);
    part = [];
  };
  for (const words of address.split(/[,;\r\n]+/).map(plainWords)) {
    // A house number on its own belongs to what follows it, and a postal code to nothing.
    if (words.every(isNumber)) {
      part.push(...words.filter(isHouseNumber));
      continue;
    }
    for (const word of words) {
      const isNamed = part.some((earlier) => !isNumber(earlier) && !UNIT_TYPES.has(earlier));
      part.push(word);
      if (isNamed && PLACE_TYPES.has(word)) end();
    }
    end();
  }
  return parts;
}

/** Such as "Victoria Island" or "Lekki Phase 1", but not "Room 12", "7 Allen" or "Moremi Hall". */
const isArea = (part: string[]) =>
  !isHouseNumber(part[0]) &&
  !NEARBY.has(part[0]) &&
  !part.some((word) => PLACE_TYPES.has(word) || UNIT_TYPES.has(word));

/** The parts before the area, town, state and country. The first always counts. */
function doorParts(address: string): string[][] {
  const parts = partsOf(address);
  if (parts.length > 1 && parts.at(-1)?.join('') === 'nigeria') parts.pop();
  // "Flat 3" alone is no street, so what follows it is the first part that says more.
  const first = parts.findIndex((part) => !part.every((word) => isNumber(word) || UNIT_TYPES.has(word)));
  const most = Math.max(1, first + 1, parts.length - 2);
  while (parts.length > most && isArea(parts[parts.length - 1])) parts.pop();
  return parts;
}

/** Less than this, such as "1 a", also stands in ordinary text. */
const MIN_JOINED = 5;
const MIN_WORD = 4;

/** Words that lead to a door or name a street as such: "12 Allen", "Block 7", "Marina Road". */
function phrasesOf(part: string[]): string[] {
  const phrases = part.flatMap((word, i) => {
    const next = part[i + 1];
    if (next === undefined || isNumber(word) === isNumber(next)) return [];
    const isDoor = isNumber(word)
      ? isHouseNumber(word) && !UNIT_TYPES.has(next)
      : UNIT_TYPES.has(word) || PLACE_TYPES.has(word);
    return isDoor ? [word + next] : [];
  });
  const named = part.filter((word) => !isNumber(word) && !UNIT_TYPES.has(word));
  const isPlace = named.length > 1 && named.some((word) => PLACE_TYPES.has(word));
  return isPlace ? [...phrases, named.join('')] : phrases;
}

const isPlain = (word: string) =>
  isNumber(word) ||
  [PLACE_TYPES, UNIT_TYPES, NEARBY, TOWNS, COMMON_WORDS].some((words) => words.has(word));

/**
 * With `isName`, words alone do not count: a customer or a product may share one with the address, and
 * their names are shown as such.
 */
export function givesAwayAddress(text: string, address: string, isName: boolean): boolean {
  const said = plainWords(text);
  const joined = said.join('');
  const holds = (phrase: string) => phrase.length >= MIN_JOINED && joined.includes(phrase);
  return doorParts(address).some((part) => {
    if (phrasesOf(part).some(holds)) return true;
    if (isName) return false;
    const own = part.filter((word) => !isPlain(word));
    // Short words, as in "Ola Ayo", only count together.
    return own.some((word) => word.length >= MIN_WORD && said.includes(word)) ||
      (own.length > 1 && holds(own.join('')));
  });
}
