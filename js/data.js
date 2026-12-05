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
  jinja: { label: 'Sanctuaire', sub: 'shintō', mark: '社' },
  autre: { label: 'Autre lieu', sub: 'château…', mark: '◎' },
};

export const TOAT_MAX = 5;

