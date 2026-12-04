import type { SVGProps } from 'react';

export type IconName =
  | 'pencil'
  | 'marker'
  | 'trash'
  | 'save'
  | 'board'
  | 'list'
  | 'link'
  | 'linkSource'
  | 'linkTarget'
  | 'close'
  | 'record'
  | 'image'
  | 'calendar'
  | 'folder'
  | 'text'
  | 'line'
  | 'rectangle'
  | 'keyboard'
  | 'search'
  | 'sidebar'
  | 'login'
  | 'people'
  | 'invite'
  | 'copy'
  | 'paste'
  | 'palette'
  | 'like'
  | 'dislike'
  | 'plus';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'name'> {
  name: IconName;
  size?: number;
}

const paths: Record<IconName, string> = {
  pencil: 'm16 4 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z',
  marker:
    'M9 10l7-7a1.5 1.5 0 0 1 2.1 0l3 3a1.5 1.5 0 0 1 0 2.1l-7 7L9 10Zm0 0-3 3v2l3 3h2l3-3m-8 0-3 3 3 3 3-3M3 21h13',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12l4 4v12a2 2 0 0 1-2 2ZM7 3v6h10V3M7 21v-8h10v8',
  board: 'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
  linkSource: 'M9 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0Zm0 0h12m-3-3 3 3-3 3',
  linkTarget: 'M21 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM3 12h12M6 9l-3 3 3 3',
  close: 'm6 6 12 12M6 18 18 6',
  image: 'M3 4h18v16H3ZM3 16l5-5 4 4 3-3 6 6M15 8h1',
  calendar: 'M3 5h18v16H3ZM3 10h18M8 3v4m8-4v4',
  record: 'M5 3h9l5 5v13H5ZM14 3v5h5M8 12h8M8 16h8',
  folder: 'M3 5h6l2 3h10v11H3Z',
  text: 'M4 6V4h16v2M12 4v16M8 20h8',
  line: 'M4 20 20 4',
  rectangle: 'M3 6h18v12H3Z',
  keyboard: 'M2 5h20v14H2ZM6 9h1m4 0h1m4 0h1M6 13h1m4 0h1m4 0h1M8 16h8',
  search: 'M20 20l-4.5-4.5M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
  sidebar: 'M3 5h18v14H3ZM9 5v14',
  login: 'M13 4h7v16h-7M3 12h11m-4-4 4 4-4 4',
  people:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-3-12a4 4 0 0 1 0 8M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  invite:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m17-13v6m-3-3h6M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  copy: 'M8 8h12v12H8ZM16 8V4H4v12h4',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v5H8ZM9 12h6M9 16h6',
  palette:
    'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.4 2 2 0 0 1 1.5-3.4h2a3 3 0 0 0 3-3A9 9 0 0 0 12 3ZM7 11h.01M10 7.5h.01M15 7.5h.01M18 11h.01',
  like: 'M3 10h4v11H3zM7 11l5-8c2 0 3 1 2 4l-1 3h6a2 2 0 0 1 2 2.5l-2 7a2 2 0 0 1-2 1.5h-6l-4-2',
  dislike: 'M3 3h4v11H3zM7 13l5 8c2 0 3-1 2-4l-1-3h6a2 2 0 0 0 2-2.5l-2-7A2 2 0 0 0 17 3h-6L7 5',
  plus: 'M12 5v14M5 12h14',
};

export function Icon({ name, size = 18, className = '', ...props }: IconProps) {
  return (
    <svg
      {...props}
      className={`ui-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={paths[name]} />
    </svg>
  );
}
