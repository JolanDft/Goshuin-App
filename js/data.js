// Préfectures du Japon (ordre officiel, du nord au sud)
export const PREFECTURES = [
  ['Hokkaidō', '北海道'], ['Aomori', '青森県'], ['Iwate', '岩手県'], ['Miyagi', '宮城県'], ['Akita', '秋田県'],
  ['Yamagata', '山形県'], ['Fukushima', '福島県'], ['Ibaraki', '茨城県'], ['Tochigi', '栃木県'], ['Gunma', '群馬県'],
  ['Saitama', '埼玉県'], ['Chiba', '千葉県'], ['Tōkyō', '東京都'], ['Kanagawa', '神奈川県'], ['Niigata', '新潟県'],
  ['Toyama', '富山県'], ['Ishikawa', '石川県'], ['Fukui', '福井県'], ['Yamanashi', '山梨県'], ['Nagano', '長野県'],
  ['Gifu', '岐阜県'], ['Shizuoka', '静岡県'], ['Aichi', '愛知県'], ['Mie', '三重県'], ['Shiga', '滋賀県'],
  ['Kyōto', '京都府'], ['Ōsaka', '大阪府'], ['Hyōgo', '兵庫県'], ['Nara', '奈良県'], ['Wakayama', '和歌山県'],
  ['Tottori', '鳥取県'], ['Shimane', '島根県'], ['Okayama', '岡山県'], ['Hiroshima', '広島県'], ['Yamaguchi', '山口県'],
  ['Tokushima', '徳島県'], ['Kagawa', '香川県'], ['Ehime', '愛媛県'], ['Kōchi', '高知県'], ['Fukuoka', '福岡県'],
  ['Saga', '佐賀県'], ['Nagasaki', '長崎県'], ['Kumamoto', '熊本県'], ['Ōita', '大分県'], ['Miyazaki', '宮崎県'],
  ['Kagoshima', '鹿児島県'], ['Okinawa', '沖縄県'],
].map(([fr, ja]) => ({ fr, ja }));

const plain = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ou/g, 'o').replace(/oo/g, 'o');

// Retrouve la préfecture à partir d'un texte renvoyé par la recherche de lieu.
export function matchPrefecture(text) {
  if (!text) return '';
  for (const p of PREFECTURES) if (text.includes(p.ja) || text.includes(p.ja.replace(/[都府県]$/, ''))) return p.fr;
  const t = plain(text);
  for (const p of PREFECTURES) {
    const r = plain(p.fr);
    if (new RegExp(`(^|[^a-z])${r}([^a-z]|$)`).test(t)) return p.fr;
  }
  return '';
}

// Ce qu'on peut acheter dans un temple
export const ITEMS = {
  ecrit: { label: 'Goshuin écrit', short: 'Écrit', icon: '筆' },
  imprime: { label: 'Goshuin imprimé', short: 'Imprimé', icon: '印' },
  goshuincho: { label: 'Goshuinchō (carnet)', short: 'Carnet', icon: '帳' },
  autre: { label: 'Autre', short: 'Autre', icon: '他' },
};

export const KINDS = {
  tera: { label: 'Temple', sub: 'bouddhiste', mark: '寺' },
  jinja: { label: 'Sanctuaire', sub: 'shintō', mark: '⛩' },
};

export const TOAT_MAX = 5;

// Position approximative du centre de chaque préfecture (pour écrire son nom sur la carte)
export const PREF_CENTERS = {
  'Hokkaidō': [43.3, 142.8], 'Aomori': [40.7, 140.9], 'Iwate': [39.6, 141.3], 'Miyagi': [38.45, 140.9], 'Akita': [39.7, 140.3],
  'Yamagata': [38.45, 140.1], 'Fukushima': [37.4, 140.2], 'Ibaraki': [36.3, 140.3], 'Tochigi': [36.7, 139.8], 'Gunma': [36.5, 139.0],
  'Saitama': [36.0, 139.35], 'Chiba': [35.5, 140.2], 'Tōkyō': [35.7, 139.4], 'Kanagawa': [35.4, 139.3], 'Niigata': [37.5, 138.9],
  'Toyama': [36.6, 137.2], 'Ishikawa': [36.8, 136.75], 'Fukui': [35.85, 136.2], 'Yamanashi': [35.6, 138.6], 'Nagano': [36.1, 138.0],
  'Gifu': [35.8, 137.0], 'Shizuoka': [35.0, 138.3], 'Aichi': [35.0, 137.2], 'Mie': [34.5, 136.4], 'Shiga': [35.2, 136.1],
  'Kyōto': [35.25, 135.4], 'Ōsaka': [34.6, 135.5], 'Hyōgo': [35.0, 134.8], 'Nara': [34.3, 135.9], 'Wakayama': [33.9, 135.4],
  'Tottori': [35.4, 133.8], 'Shimane': [35.05, 132.6], 'Okayama': [34.9, 133.8], 'Hiroshima': [34.6, 132.75], 'Yamaguchi': [34.2, 131.5],
  'Tokushima': [33.9, 134.3], 'Kagawa': [34.25, 134.0], 'Ehime': [33.6, 132.8], 'Kōchi': [33.4, 133.3], 'Fukuoka': [33.6, 130.65],
  'Saga': [33.3, 130.1], 'Nagasaki': [32.95, 129.9], 'Kumamoto': [32.6, 130.8], 'Ōita': [33.2, 131.4], 'Miyazaki': [32.2, 131.3],
  'Kagoshima': [31.6, 130.6], 'Okinawa': [26.5, 127.9],
};
