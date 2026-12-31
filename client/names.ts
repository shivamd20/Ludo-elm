// Each name in Hindi and in English. The first words read the same for anyone.
const FIRST = [
  ["बहादुर", "Brave"], ["चतुर", "Clever"], ["तेज़", "Swift"], ["मस्त", "Jolly"],
  ["नटखट", "Naughty"], ["ख़ुशदिल", "Merry"], ["होशियार", "Smart"], ["शानदार", "Grand"],
];
const SECOND = [
  ["मोर", "Peacock"], ["शेर", "Lion"], ["हाथी", "Elephant"], ["हिरन", "Deer"], ["बाज़", "Falcon"],
  ["कोयल", "Koel"], ["तितली", "Butterfly"], ["मछली", "Fish"], ["गिलहरी", "Squirrel"], ["हंस", "Swan"],
];

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export function randomName(): [hindi: string, english: string] {
  const a = pick(FIRST);
  const b = pick(SECOND);
  return [`${a[0]} ${b[0]}`, `${a[1]} ${b[1]}`];
}
