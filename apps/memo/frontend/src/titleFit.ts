export const defaultTitleFontSize = 28;

export function fitTitleFont(
  probe: HTMLElement,
  maximum: number,
  fits: (fontSize: number) => boolean,
): number {
  let minimum = 11;
  while (minimum < maximum) {
    const fontSize = Math.ceil((minimum + maximum) / 2);
    probe.style.fontSize = `${fontSize}px`;
    if (fits(fontSize)) minimum = fontSize;
    else maximum = fontSize - 1;
  }
  probe.style.fontSize = `${minimum}px`;
  return minimum;
}
