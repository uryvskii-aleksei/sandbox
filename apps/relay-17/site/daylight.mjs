import { seasonAt } from './weather.mjs';

export function daylightAt(minute) {
  const shift = Math.round(100 * seasonAt(minute).winter);
  const time = minute % 1440;
  const dawn = 5 * 60 + shift;
  const sunrise = 7 * 60 + shift;
  const dusk = 18 * 60 - shift;
  const sunset = 21 * 60 - shift;
  if (time < dawn || time >= sunset) return { period: 'Ночь', darkness: 1, twilight: 0 };
  if (time >= sunrise && time < dusk) return { period: 'День', darkness: 0, twilight: 0 };

  const evening = time >= dusk;
  const transition = evening ? (time - dusk) / (sunset - dusk) : (time - dawn) / (sunrise - dawn);
  const dark = evening ? transition : 1 - transition;
  return {
    period: evening ? 'Вечер' : 'Утро',
    darkness: dark * dark * (3 - 2 * dark),
    twilight: Math.sin(Math.PI * transition),
  };
}
