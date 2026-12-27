// Les hôtels de démonstration. Tout est fictif : noms, adresses, numéros, mots de passe Wi-Fi, employés.
// Les adresses utilisent des numéros qui n'existent pas (9-99-99) et chaque hôtel le dit dans sa première info.
//
// Les cartes indiquent les chambres par leur numéro (`n`) ; le script les remplace par l'identifiant de la chambre.

const range = (floor, from, to) => {
  const out = [];
  for (let i = from; i <= to; i++) out.push(`${floor}${String(i).padStart(2, '0')}`);
  return out;
};

// Étage type : chambres en haut et en bas d'un couloir, ascenseur à gauche, escalier à droite.
// Les chambres du bas sont posées à l'envers, pour que les numéros fassent le tour du couloir.
function corridorFloor(name, numbers, { elevator = true, extras = [] } = {}) {
  const half = Math.ceil(numbers.length / 2);
  const cols = half + 2;
  const cells = [];
  numbers.slice(0, half).forEach((n, i) => cells.push({ x: i + 1, y: 0, t: 'room', n }));
  numbers.slice(half).reverse().forEach((n, i) => cells.push({ x: i + 1, y: 2, t: 'room', n }));
  for (let x = 0; x < cols; x++) cells.push({ x, y: 1, t: 'hall' });
  const hallAt = (x) => cells.find((c) => c.y === 1 && c.x === x);
  if (elevator) hallAt(0).t = 'elevator';
  hallAt(cols - 1).t = 'stairs';
  return { name, cols, rows: 3, cells: [...cells, ...extras] };
}

/* ------------------------------------------------------------------ */
/* 1. Hôtel de ville : 6 étages de chambres, mode chronométré activé   */
/* ------------------------------------------------------------------ */
const asakusaFloors = [2, 3, 4, 5, 6, 7].map((f) => ({ floor: String(f), numbers: range(f, 1, 10) }));

const ASAKUSA = {
  id: 'hdemo-asakusa',
  slug: 'asakusa',
  name: 'ホテル みなと桜 浅草',
  // Dictionnaire de noms propres pour la traduction (réglage du director)
  glossary: [
    { term: 'みなと桜', latin: 'Minato Sakura' },
    { term: '浅草寺', latin: 'Sensō-ji' },
    { term: '仲見世', latin: 'Nakamise' },
    { term: '人形焼', latin: 'ningyo-yaki' },
  ],
  timingMode: true,
  phone: '03-0000-1234', // numéro fictif (0000 n'existe pas)
  extension: '9',
  rooms: asakusaFloors.flatMap(({ floor, numbers }) => numbers.map((number) => ({ number, floor }))),
  cleanMinutes: [18, 32], // durée habituelle d'un ménage (min, max)
  plan: [
    {
      name: '1',
      cols: 7,
      rows: 3,
      cells: [
        { x: 1, y: 0, t: 'front' },
        { x: 2, y: 0, t: 'other', label: 'ロビー' },
        { x: 3, y: 0, t: 'restaurant' },
        { x: 4, y: 0, t: 'restaurant' },
        { x: 5, y: 0, t: 'shop' },
        { x: 0, y: 1, t: 'elevator' },
        ...[1, 2, 3, 4, 5].map((x) => ({ x, y: 1, t: 'hall' })),
        { x: 6, y: 1, t: 'stairs' },
        { x: 1, y: 2, t: 'toilet' },
        { x: 2, y: 2, t: 'other', label: 'コインランドリー' },
        { x: 3, y: 2, t: 'exit' },
        { x: 4, y: 2, t: 'exitTo', label: '浅草駅' },
        { x: 5, y: 2, t: 'vending' },
      ],
    },
    ...asakusaFloors.map(({ floor, numbers }) =>
      corridorFloor(floor, numbers, {
        extras: [
          ...(floor === '3' || floor === '5' ? [{ x: 0, y: 0, t: 'vending' }] : []),
          ...(floor === '5' ? [{ x: 0, y: 2, t: 'other', label: '製氷機' }] : []),
        ],
      }),
    ),
  ],
  staff: [
    { username: 'demo-asakusa-front', name: '佐藤 さくら', job: 'front' },
    { username: 'demo-asakusa-front2', name: 'Lucas Martin', job: 'front' },
    { username: 'demo-asakusa-hk1', name: '鈴木 健太', job: 'housekeeping' },
    { username: 'demo-asakusa-hk2', name: '高橋 ゆい', job: 'housekeeping' },
    { username: 'demo-asakusa-hk3', name: '伊藤 翔', job: 'housekeeping' },
    { username: 'demo-asakusa-manager', name: '山本 直樹', job: 'manager' },
  ],
  info: [
    ['info', 'ようこそ', 'ホテル みなと桜 浅草へようこそ。※ デモ用の架空のホテルです。', 'Welcome', 'Welcome to Hotel Minato Sakura Asakusa. * This is a fictional hotel for demonstration.'],
    ['key', 'チェックイン・チェックアウト', 'チェックイン 15:00〜、チェックアウト 11:00 まで。レイトチェックアウト（13:00 まで）は 1 時間 1,000 円です。', 'Check-in / check-out', 'Check-in from 15:00, check-out by 11:00. Late check-out (until 13:00) is 1,000 yen per hour.'],
    ['utensils', '朝食', '1 階レストラン「さくら」で 6:30〜10:00（最終入店 9:30）。和洋ビュッフェ、お一人様 1,800 円です。', 'Breakfast', 'At restaurant "Sakura" on the 1st floor, 6:30-10:00 (last entry 9:30). Japanese and Western buffet, 1,800 yen per person.'],
    ['wifi', 'Wi-Fi', 'ネットワーク：MINATO-GUEST\nパスワード：sakura2026demo', 'Wi-Fi', 'Network: MINATO-GUEST\nPassword: sakura2026demo'],
    ['clock', 'コインランドリー', '1 階、24 時間ご利用いただけます。洗濯 300 円、乾燥 30 分 100 円。洗剤は自動で入ります。', 'Coin laundry', '1st floor, open 24 hours. Washing 300 yen, drying 100 yen per 30 minutes. Detergent is added automatically.'],
    ['bell', '館内のご案内', '自動販売機は 1・3・5 階、製氷機は 5 階にあります。全館禁煙です。', 'Around the hotel', 'Vending machines on floors 1, 3 and 5, ice machine on the 5th floor. The whole hotel is non-smoking.'],
    ['door', 'お荷物のお預かり', 'チェックアウト後も 18:00 までフロントでお荷物をお預かりします。', 'Luggage storage', 'After check-out, we can keep your luggage at the front desk until 18:00.'],
    ['car', 'アクセス', '東京メトロ「浅草駅」から徒歩 6 分。\n住所：東京都台東区浅草 9-99-99（架空の住所）', 'Access', '6-minute walk from Asakusa Station (Tokyo Metro).\nAddress: 9-99-99 Asakusa, Taito-ku, Tokyo (fictional address)'],
    ['phone', 'フロント', '客室の電話で「9」を押すとフロントにつながります（24 時間）。', 'Front desk', 'Press "9" on the room phone to reach the front desk (24 hours).'],
    ['pin', '周辺観光', '浅草寺や仲見世まで歩いてすぐです。スタッフのおすすめをまとめました。', 'Nearby', 'Sensō-ji and Nakamise are a short walk away. Here are our staff picks.', [
      { name: '浅草寺', minutes: 5, text: '朝7時前なら人が少なく、ゆっくりお参りできます。', en: ['Sensō-ji Temple', 'Come before 7 am for a quiet visit.'] },
      { name: '仲見世通り', minutes: 4, text: '人形焼きと揚げまんじゅうの食べ歩きがおすすめです。', en: ['Nakamise Street', 'Try ningyo-yaki and fried manju as you walk.'], coupon: ['人形焼を1個サービスいたします。', 'We will give you one extra ningyo-yaki.'], couponUntil: '2027-03-31', shopPin: '1234' },
      { name: '隅田公園', minutes: 7, text: '川沿いの散歩道からスカイツリーがよく見えます。', en: ['Sumida Park', 'Great view of the Skytree from the riverside path.'] },
      { name: '東京スカイツリー', minutes: 20, text: '夕方の展望デッキは予約をおすすめします。', en: ['Tokyo Skytree', 'Book the observation deck in advance for sunset.'] },
    ]],
    ['chat', 'よくある質問', 'お客様からよくいただくご質問です。', 'FAQ', 'Questions our guests often ask.', null, [
      { q: 'チェックアウト後に荷物を預けられますか？', a: 'はい、18:00 までフロントでお預かりします。', en: ['Can I leave my luggage after check-out?', 'Yes, the front desk can keep your luggage until 18:00.'] },
      { q: 'タオルを追加でもらえますか？', a: 'はい、アプリの「リクエスト」から、またはフロントでお申し付けください。', en: ['Can I get extra towels?', 'Yes, ask through "Requests" in this app or at the front desk.'] },
      { q: '近くにコンビニはありますか？', a: 'ホテルを出て右、徒歩 2 分のところにあります（24 時間営業）。', en: ['Is there a convenience store nearby?', 'Yes, turn right out of the hotel, 2 minutes on foot (open 24 hours).'] },
      { q: '空港までどう行けばいいですか？', a: '浅草駅から京急線直通で羽田空港まで約 45 分、成田空港までは約 60 分です。', en: ['How do I get to the airport?', 'From Asakusa Station, direct trains reach Haneda in about 45 minutes and Narita in about 60 minutes.'] },
      { q: 'クレジットカードは使えますか？', a: 'はい、主なクレジットカードと交通系 IC カードがご利用いただけます。', en: ['Can I pay by credit card?', 'Yes, we accept major credit cards and transit IC cards.'] },
    ]],
  ],
  // Catalogue « sur la note » (room service, boutique) : prix en yens TTC, anglais écrit à la main.
  products: [
    { icon: 'bottle', name: '生ビール（中）', text: 'お部屋までお持ちします。', price: 700, en: ['Draft beer (medium)', 'Brought to your room.'] },
    { icon: 'cup', name: 'ほうじ茶ラテ', text: '温かい・冷たいをお選びください。', price: 500, en: ['Hojicha latte', 'Hot or iced, your choice.'] },
    { icon: 'utensils', name: '人形焼（5個入り）', text: '仲見世の老舗の人形焼です。', price: 600, en: ['Ningyo-yaki (5 pcs)', 'From a long-established shop on Nakamise.'] },
    { icon: 'shop', name: '手ぬぐい（桜柄）', text: 'おみやげに人気です。', price: 1200, en: ['Tenugui towel (cherry blossom)', 'A popular souvenir.'] },
    { icon: 'sparkle', name: 'ズボンプレッサー貸出', text: '1泊につき。', price: 300, en: ['Trouser press rental', 'Per night.'] },
  ],
  facilities: [
    { icon: 'sparkle', name: '着物レンタル体験', text: 'スタッフが着付けをします。着物で浅草散策へどうぞ。', en: ['Kimono rental', 'Our staff will dress you. Enjoy a walk around Asakusa in kimono.'], from: '10:00', to: '16:00', slotMin: 120, capacity: 4 },
    { icon: 'clock', name: 'フィットネスルーム', text: '2 階。ランニングマシン 2 台とダンベルがあります。', en: ['Fitness room', '2nd floor. Two treadmills and dumbbells.'], from: '06:00', to: '22:00', slotMin: 60, capacity: 3 },
  ],
};

/* ------------------------------------------------------------------ */
/* 2. Ryokan : bains privés réservables, carte avec annexe             */
/* ------------------------------------------------------------------ */
const ryokan1F = range(1, 1, 6);
const ryokan2F = range(2, 1, 8);
const ryokan3F = range(3, 1, 8);

const TSUKIMIAN = {
  id: 'hdemo-tsukimian',
  slug: 'tsukimian',
  name: '湯けむりの宿 月見庵',
  glossary: [
    { term: '月見庵', latin: 'Tsukimian' },
    { term: '湯けむり橋', latin: 'Yukemuri Bridge' },
    { term: '貸切風呂「月」', latin: 'Tsuki private bath' },
    { term: '月見の足湯', latin: 'Tsukimi Foot Bath' },
  ],
  timingMode: false,
  phone: '0460-00-0000', // numéro fictif
  extension: '0',
  rooms: [
    ...ryokan1F.map((number) => ({ number, floor: '1' })),
    ...ryokan2F.map((number) => ({ number, floor: '2' })),
    ...ryokan3F.map((number) => ({ number, floor: '3' })),
  ],
  cleanMinutes: [25, 45],
  plan: [
    {
      name: '1',
      cols: 10,
      rows: 3,
      cells: [
        { x: 0, y: 0, t: 'stairs' },
        { x: 1, y: 0, t: 'front' },
        { x: 2, y: 0, t: 'shop' },
        { x: 3, y: 0, t: 'restaurant' },
        { x: 4, y: 0, t: 'restaurant' },
        { x: 5, y: 0, t: 'toilet' },
        { x: 6, y: 0, t: 'bath' },
        { x: 7, y: 0, t: 'bath' },
        { x: 8, y: 0, t: 'other', label: '卓球台' },
        { x: 9, y: 0, t: 'other', label: '足湯' },
        { x: 0, y: 1, t: 'elevator' },
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 1, t: 'hall' })),
        { x: 9, y: 1, t: 'exitTo', label: '別館・露天風呂' },
        { x: 0, y: 2, t: 'exit' },
        ...ryokan1F.map((n, i) => ({ x: i + 1, y: 2, t: 'room', n })),
        { x: 7, y: 2, t: 'vending' },
      ],
    },
    corridorFloor('2', ryokan2F, { extras: [{ x: 5, y: 0, t: 'toilet' }] }),
    corridorFloor('3', ryokan3F, { extras: [{ x: 5, y: 0, t: 'other', label: '休憩処' }] }),
  ],
  staff: [
    { username: 'demo-tsukimian-front', name: '中村 あかり', job: 'front' },
    { username: 'demo-tsukimian-hk1', name: '小林 大輔', job: 'housekeeping' },
    { username: 'demo-tsukimian-hk2', name: '加藤 みどり', job: 'housekeeping' },
    { username: 'demo-tsukimian-okami', name: '吉田 千代', job: 'manager' },
  ],
  info: [
    ['info', 'ようこそ', '湯けむりの宿 月見庵へようこそ。※ デモ用の架空の旅館です。', 'Welcome', 'Welcome to Yukemuri no Yado Tsukimian. * This is a fictional ryokan for demonstration.'],
    ['key', 'チェックイン・チェックアウト', 'チェックイン 15:00〜、チェックアウト 10:00 まで。', 'Check-in / check-out', 'Check-in from 15:00, check-out by 10:00.'],
    ['utensils', '夕食', '1 階「食事処 葉月」にて、18:00 または 19:30 から。季節の会席料理です。お時間はフロントでお選びください。', 'Dinner', 'At "Hazuki" dining room on the 1st floor, from 18:00 or 19:30. Seasonal kaiseki cuisine. Please choose your time at the front desk.'],
    ['cup', '朝食', '7:30〜9:00、食事処 葉月にて和朝食をご用意しています。', 'Breakfast', 'Japanese breakfast at Hazuki dining room, 7:30-9:00.'],
    ['bath', '大浴場・露天風呂', '大浴場：15:00〜24:00、翌朝 6:00〜9:30。露天風呂は別館（渡り廊下の先）です。夜 22 時に男湯と女湯が入れ替わります。', 'Baths and open-air bath', 'Large bath: 15:00-24:00 and 6:00-9:30 the next morning. The open-air bath is in the annex, across the walkway. Men\'s and women\'s baths swap at 22:00.'],
    ['wifi', 'Wi-Fi', 'ネットワーク：TSUKIMIAN-WIFI\nパスワード：yukemuri2026', 'Wi-Fi', 'Network: TSUKIMIAN-WIFI\nPassword: yukemuri2026'],
    ['bed', 'お布団', 'ご夕食の間にお布団を敷きにうかがいます。ご不要の場合はお知らせください。', 'Futon', 'We will lay out your futon during dinner. Please let us know if you prefer not.'],
    ['info', '浴衣', '浴衣のまま館内・お食事処へどうぞ。サイズの交換はフロントで承ります。', 'Yukata', 'Feel free to wear your yukata in the ryokan and at dinner. Ask the front desk for another size.'],
    ['car', '送迎', '最寄り駅から無料送迎があります（14:00〜18:00、30 分ごと）。\n住所：神奈川県足柄下郡箱根町 9-99（架空の住所）', 'Shuttle', 'Free shuttle from the nearest station (14:00-18:00, every 30 minutes).\nAddress: 9-99 Hakone, Ashigarashimo-gun, Kanagawa (fictional address)'],
    ['phone', 'フロント', '客室の電話で「0」番です。23:00 以降は夜間スタッフが対応します。', 'Front desk', 'Dial "0" on the room phone. After 23:00, our night staff will answer.'],
    ['pin', '周辺観光', '温泉街は歩いて回れます。浴衣と下駄でどうぞ。', 'Nearby', 'The onsen town is easy to explore on foot. Go in your yukata and geta.', [
      { name: '月見の足湯', minutes: 3, text: '無料の足湯です。タオルはお部屋のものをお使いください。', en: ['Tsukimi Foot Bath', 'Free foot bath. Bring the towel from your room.'], coupon: ['隣の売店で温泉たまごを1個プレゼントします。', 'One free onsen egg at the kiosk next door.'], shopPin: '2580' },
      { name: '湯けむり橋', minutes: 6, text: '夜はライトアップされます（21時まで）。', en: ['Yukemuri Bridge', 'Lit up at night until 9 pm.'] },
      { name: '温泉神社', minutes: 12, text: '石段の上から温泉街を見渡せます。', en: ['Onsen Shrine', 'View over the onsen town from the top of the stone steps.'] },
    ]],
    ['chat', 'よくある質問', 'お客様からよくいただくご質問です。', 'FAQ', 'Questions our guests often ask.', null, [
      { q: '浴衣のまま外に出てもいいですか？', a: 'はい、温泉街は浴衣と下駄でお散歩いただけます。下駄はフロント横にございます。', en: ['Can I go outside in my yukata?', 'Yes, you can walk around the onsen town in yukata and geta. The geta are next to the front desk.'] },
      { q: 'タトゥーがあっても大浴場に入れますか？', a: '大浴場はご遠慮いただいております。貸切風呂はご利用いただけますので、アプリから予約してください。', en: ['Can I use the public bath with tattoos?', 'Sorry, tattoos are not allowed in the public bath. You can use the private bath: book it in this app.'] },
      { q: '夕食の時間を変更できますか？', a: '前日までにフロントへお知らせください。18:00 または 19:30 からお選びいただけます。', en: ['Can I change my dinner time?', 'Please tell the front desk by the day before. You can choose 18:00 or 19:30.'] },
      { q: '駅までの送迎はありますか？', a: 'はい、14:00〜18:00 は 30 分ごとに無料送迎があります。お帰りの際はフロントにお声がけください。', en: ['Is there a shuttle to the station?', 'Yes, a free shuttle runs every 30 minutes from 14:00 to 18:00. For your departure, please ask the front desk.'] },
      { q: '食物アレルギーに対応できますか？', a: 'ご予約時またはチェックインの際にお知らせください。料理長が確認いたします。', en: ['Can you handle food allergies?', 'Please tell us when booking or at check-in. The head chef will check with you.'] },
    ]],
  ],
  products: [
    { icon: 'bottle', name: '地ビール', text: '箱根の地ビールです。', price: 800, en: ['Local craft beer', 'Craft beer from Hakone.'] },
    { icon: 'cup', name: '日本酒（一合）', text: '冷酒・熱燗をお選びください。', price: 900, en: ['Sake (180 ml)', 'Chilled or warm, your choice.'] },
    { icon: 'utensils', name: '温泉まんじゅう（6個）', text: '宿の売店で人気の品です。', price: 900, en: ['Onsen manju (6 pcs)', 'A favourite from our shop.'] },
    { icon: 'bath', name: '入浴剤セット', text: '温泉の香りをご自宅で。', price: 1100, en: ['Bath salts set', 'Take the onsen scent home.'] },
    { icon: 'star', name: '販売用の浴衣', text: '館内でお使いの浴衣をお買い求めいただけます。サイズはフロントにお伝えください。', price: 4500, en: ['Yukata (to buy)', 'Buy the yukata you wear at the inn. Tell the front desk your size.'] },
  ],
  facilities: [
    { icon: 'bath', name: '貸切風呂「月」', text: '檜の内風呂です。ご家族やお二人で 45 分間ご利用いただけます。', en: ['Private bath "Tsuki"', 'Indoor hinoki-wood bath, for families or couples, 45 minutes.'], from: '15:00', to: '23:00', slotMin: 45, capacity: 1 },
    { icon: 'bath', name: '貸切風呂「花」', text: '岩造りの露天風呂です。45 分間の貸切です。', en: ['Private bath "Hana"', 'Open-air rock bath, private for 45 minutes.'], from: '15:00', to: '23:00', slotMin: 45, capacity: 1 },
    { icon: 'cup', name: '茶道体験', text: 'お抹茶と季節の和菓子。約 1 時間です。', en: ['Tea ceremony', 'Matcha and seasonal Japanese sweets, about 1 hour.'], from: '14:00', to: '17:00', slotMin: 60, capacity: 6 },
  ],
};

/* ------------------------------------------------------------------ */
/* 3. Petite maison d'hôtes : pas d'ascenseur                          */
/* ------------------------------------------------------------------ */
const komorebi1F = range(1, 1, 5);
const komorebi2F = range(2, 1, 6);

const KOMOREBI = {
  id: 'hdemo-komorebi',
  slug: 'komorebi',
  name: 'ゲストハウス こもれび 京都東山',
  glossary: [
    { term: 'こもれび', latin: 'Komorebi' },
    { term: '二年坂', latin: 'Ninenzaka' },
    { term: '三年坂', latin: 'Sannenzaka' },
    { term: '八坂神社', latin: 'Yasaka Shrine' },
  ],
  timingMode: false,
  phone: '075-000-0000', // numéro fictif ; pas de téléphone dans les chambres
  rooms: [...komorebi1F.map((number) => ({ number, floor: '1' })), ...komorebi2F.map((number) => ({ number, floor: '2' }))],
  cleanMinutes: [15, 28],
  plan: [
    {
      name: '1',
      cols: 6,
      rows: 3,
      cells: [
        { x: 0, y: 0, t: 'exit' },
        { x: 1, y: 0, t: 'front' },
        { x: 2, y: 0, t: 'other', label: 'ラウンジ' },
        { x: 3, y: 0, t: 'other', label: 'キッチン' },
        { x: 4, y: 0, t: 'toilet' },
        { x: 5, y: 0, t: 'bath' },
        ...[0, 1, 2, 3, 4].map((x) => ({ x, y: 1, t: 'hall' })),
        { x: 5, y: 1, t: 'stairs' },
        ...komorebi1F.map((n, i) => ({ x: i, y: 2, t: 'room', n })),
      ],
    },
    {
      name: '2',
      cols: 6,
      rows: 3,
      cells: [
        ...komorebi2F.slice(0, 3).map((n, i) => ({ x: i + 1, y: 0, t: 'room', n })),
        { x: 5, y: 0, t: 'toilet' },
        ...[0, 1, 2, 3, 4].map((x) => ({ x, y: 1, t: 'hall' })),
        { x: 5, y: 1, t: 'stairs' },
        { x: 0, y: 2, t: 'other', label: '物干し場' },
        ...komorebi2F.slice(3).reverse().map((n, i) => ({ x: i + 1, y: 2, t: 'room', n })),
      ],
    },
  ],
  staff: [
    { username: 'demo-komorebi-front', name: 'Emma Schneider', job: 'front' },
    { username: 'demo-komorebi-hk', name: '森 ひかる', job: 'housekeeping' },
  ],
  info: [
    ['info', 'ようこそ', 'ゲストハウス こもれび 京都東山へようこそ。※ デモ用の架空の宿です。', 'Welcome', 'Welcome to Guesthouse Komorebi Kyoto Higashiyama. * This is a fictional guesthouse for demonstration.'],
    ['key', 'チェックイン・チェックアウト', 'チェックイン 16:00〜21:00。21 時以降に到着される場合はご連絡ください。チェックアウトは 10:00 までです。', 'Check-in / check-out', 'Check-in 16:00-21:00. Please contact us if you arrive after 21:00. Check-out by 10:00.'],
    ['wifi', 'Wi-Fi', 'ネットワーク：KOMOREBI-STAY\nパスワード：higashiyama88', 'Wi-Fi', 'Network: KOMOREBI-STAY\nPassword: higashiyama88'],
    ['cup', 'ラウンジ', '1 階ラウンジのコーヒーと日本茶はご自由にどうぞ（7:00〜22:00）。', 'Lounge', 'Free coffee and Japanese tea in the 1st-floor lounge (7:00-22:00).'],
    ['door', '玄関', '玄関は 23:00 に施錠します。暗証番号は 4826# です（デモ用）。', 'Entrance', 'The entrance is locked at 23:00. The door code is 4826# (demo).'],
    ['info', 'ゴミの分別', '燃えるゴミ・缶とびん・ペットボトルに分けて、1 階キッチン横の箱へお願いします。', 'Recycling', 'Please sort burnable waste, cans and bottles, and PET bottles into the boxes next to the 1st-floor kitchen.'],
    ['clock', '静かな時間', '22:00〜7:00 はお静かにお願いします。町家の壁は薄めです。', 'Quiet hours', 'Please keep quiet from 22:00 to 7:00. The walls of the old townhouse are thin.'],
    ['car', 'アクセス', '市バス「東山安井」から徒歩 4 分。\n住所：京都府京都市東山区 9-99（架空の住所）', 'Access', '4-minute walk from the Higashiyama Yasui bus stop.\nAddress: 9-99 Higashiyama-ku, Kyoto (fictional address)'],
    ['pin', '周辺観光', '東山の名所は歩いて回れます。朝早い時間がおすすめです。', 'Nearby', 'Higashiyama sights are within walking distance. Early morning is best.', [
      { name: '八坂神社', minutes: 6, text: '夜も境内に入れます。提灯がきれいです。', en: ['Yasaka Shrine', 'Open at night too; the lanterns are beautiful.'] },
      { name: '二年坂・三年坂', minutes: 8, text: '石畳の坂道。お店は10時ごろから開きます。', en: ['Ninenzaka & Sannenzaka', 'Stone-paved slopes. Shops open around 10 am.'], coupon: ['茶店で抹茶ソフトクリームを50円引きでご提供します。', '¥50 off matcha soft-serve at the tea shop.'], couponUntil: '2027-02-28', shopPin: '3456' },
      { name: '清水寺', minutes: 15, text: '6時から参拝できます。朝の舞台は空いています。', en: ['Kiyomizu-dera', 'Opens at 6 am; the stage is quiet in the morning.'] },
    ]],
    ['chat', 'よくある質問', 'お客様からよくいただくご質問です。', 'FAQ', 'Questions our guests often ask.', null, [
      { q: '門限はありますか？', a: '門限はありません。23:00 以降は玄関の暗証番号でお入りください。', en: ['Is there a curfew?', 'There is no curfew. After 23:00, use the door code to enter.'] },
      { q: 'キッチンは使えますか？', a: 'はい、1 階のキッチンは 7:00〜22:00 にご利用いただけます。使った食器は洗ってください。', en: ['Can I use the kitchen?', 'Yes, the kitchen on the 1st floor is open from 7:00 to 22:00. Please wash what you use.'] },
      { q: '自転車を借りられますか？', a: 'はい、1 日 800 円で 4 台ご用意しています。フロントでお申し込みください。', en: ['Can I rent a bicycle?', 'Yes, we have 4 bicycles at 800 yen per day. Ask at the front desk.'] },
      { q: '清水寺へはどう行けばいいですか？', a: '二年坂・三年坂を通って徒歩 15 分ほどです。朝 8 時前がおすすめです。', en: ['How do I get to Kiyomizu-dera?', 'About 15 minutes on foot through Ninenzaka and Sannenzaka. Go before 8 am.'] },
      { q: '洗濯機はありますか？', a: 'はい、1 階に洗濯機と乾燥機があります（各 300 円）。', en: ['Is there a washing machine?', 'Yes, there is a washer and a dryer on the 1st floor (300 yen each).'] },
    ]],
  ],
  products: [
    { icon: 'cup', name: '抹茶ラテ', text: '宇治抹茶を使っています。', price: 550, en: ['Matcha latte', 'Made with Uji matcha.'] },
    { icon: 'bottle', name: 'クラフトビール（京都）', text: '冷蔵庫にお入れします。', price: 750, en: ['Kyoto craft beer', 'We put it in your fridge.'] },
    { icon: 'utensils', name: '八ツ橋（10枚）', text: '京都の定番おみやげです。', price: 650, en: ['Yatsuhashi (10 pcs)', 'Classic Kyoto souvenir.'] },
    { icon: 'sparkle', name: '洗濯洗剤（1回分）', text: 'コインランドリー用です。', price: 100, en: ['Laundry detergent (1 load)', 'For the coin laundry.'] },
  ],
  facilities: [
    { icon: 'cup', name: '茶道体験', text: '町家の和室で、お抹茶と和菓子をどうぞ。', en: ['Tea ceremony', 'Matcha and Japanese sweets in a tatami room of the townhouse.'], from: '10:00', to: '16:00', slotMin: 60, capacity: 6 },
    { icon: 'car', name: 'レンタサイクル', text: '電動自転車で東山めぐり。3 時間です。', en: ['Bicycle rental', 'Explore Higashiyama by e-bike, 3 hours.'], from: '09:00', to: '18:00', slotMin: 180, capacity: 4 },
  ],
};

export const HOTELS = [ASAKUSA, TSUKIMIAN, KOMOREBI];

// Chambre « vitrine » de chaque hôtel : occupée, avec un code séjour fixe, des demandes, un chat et une réservation.
// Ses identifiants sont donnés dans scripts/seed-demo/README.md, pour montrer la vue client.
export const SHOWCASE = {
  'hdemo-asakusa': { number: '305', pin: '3050', lang: 'en', thread: 'RAMEN' },
  'hdemo-tsukimian': { number: '202', pin: '2020', lang: 'zh', thread: 'TATTOO' },
  'hdemo-komorebi': { number: '201', pin: '2010', lang: 'fr', thread: 'LATE_CHECKOUT' },
};
