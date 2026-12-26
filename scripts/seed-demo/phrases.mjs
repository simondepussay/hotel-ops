// Phrases de démonstration, écrites à la main dans les 7 langues des clients.
// Une même phrase sert de texte d'origine (dans la langue du client) et de traductions (pour le staff),
// comme si Translator était passé par là : la démo marche donc aussi sans clé Translator.
// Ordre des langues : ja, en, zh, ko, fr, es, de.

const p = (ja, en, zh, ko, fr, es, de) => ({ ja, en, zh, ko, fr, es, de });

// Demandes des clients (bouton « demande » de la vue client).
export const REQUESTS = [
  {
    kind: 'towels',
    text: p(
      'バスタオルをあと2枚お願いします。',
      'Could we have two more bath towels, please?',
      '请再给我们两条浴巾。',
      '목욕 수건 두 장 더 부탁드립니다.',
      'Pourriez-vous nous apporter deux serviettes de bain de plus ?',
      '¿Nos podrían traer dos toallas de baño más?',
      'Könnten wir bitte zwei weitere Badetücher bekommen?',
    ),
  },
  {
    kind: 'amenities',
    text: p(
      '歯ブラシをもう1本いただけますか。',
      'Could I get one more toothbrush?',
      '可以再给我一支牙刷吗？',
      '칫솔 하나 더 받을 수 있을까요?',
      'Pourrais-je avoir une brosse à dents de plus ?',
      '¿Me podrían dar otro cepillo de dientes?',
      'Könnte ich noch eine Zahnbürste bekommen?',
    ),
  },
  {
    kind: 'problem',
    text: p(
      'エアコンから大きな音がします。',
      'The air conditioner is making a loud noise.',
      '空调发出很大的噪音。',
      '에어컨에서 큰 소리가 나요.',
      'La climatisation fait beaucoup de bruit.',
      'El aire acondicionado hace mucho ruido.',
      'Die Klimaanlage macht ein lautes Geräusch.',
    ),
  },
  {
    kind: 'cleaning',
    text: p(
      '11時ごろ外出するので、その間に掃除をお願いします。',
      "We're going out around 11. Please clean the room while we're away.",
      '我们11点左右出门，请在这期间打扫房间。',
      '11시쯤 외출하니 그동안 청소 부탁드립니다.',
      'Nous sortons vers 11 h, merci de faire le ménage pendant notre absence.',
      'Saldremos hacia las 11, por favor limpien la habitación mientras tanto.',
      'Wir gehen gegen 11 Uhr aus, bitte reinigen Sie das Zimmer in der Zeit.',
    ),
  },
  {
    kind: 'other',
    text: p(
      'チェックアウト後に荷物を預けられますか。',
      'Can we leave our luggage after check-out?',
      '退房后可以寄存行李吗？',
      '체크아웃 후에 짐을 맡길 수 있나요?',
      'Pouvons-nous laisser nos bagages après le départ ?',
      '¿Podemos dejar el equipaje después del check-out?',
      'Können wir nach dem Check-out unser Gepäck hierlassen?',
    ),
  },
  {
    kind: 'amenities',
    text: p(
      '枕をもう1つお願いします。',
      'Could we have an extra pillow?',
      '能再给我们一个枕头吗？',
      '베개 하나 더 부탁드려요.',
      'Pourrions-nous avoir un oreiller supplémentaire ?',
      '¿Nos podrían dar una almohada más?',
      'Könnten wir ein zusätzliches Kissen bekommen?',
    ),
  },
  {
    kind: 'problem',
    text: p(
      'Wi-Fiにつながりません。',
      "I can't connect to the Wi-Fi.",
      '我连不上Wi-Fi。',
      '와이파이에 연결이 안 돼요.',
      "Je n'arrive pas à me connecter au Wi-Fi.",
      'No consigo conectarme al wifi.',
      'Ich kann mich nicht mit dem WLAN verbinden.',
    ),
  },
  { kind: 'towels', text: null }, // demande sans texte : juste le bouton
];

// Fils de chat : 'g' = client, 's' = staff (le staff écrit en japonais).
const RAMEN = [
  ['g', p(
    '近くでおすすめのラーメン屋はありますか？',
    'Is there a good ramen place nearby?',
    '附近有好吃的拉面店吗？',
    '근처에 맛있는 라멘집이 있나요?',
    "Y a-t-il un bon restaurant de ramen près d'ici ?",
    '¿Hay algún buen restaurante de ramen cerca?',
    'Gibt es in der Nähe ein gutes Ramen-Restaurant?',
  )],
  ['s', p(
    'はい、徒歩5分のところに人気のお店があります。フロントで地図をお渡しできます。',
    'Yes, there is a popular place a 5-minute walk away. We can give you a map at the front desk.',
    '有的，步行5分钟有一家很受欢迎的店。可以在前台领取地图。',
    '네, 걸어서 5분 거리에 인기 있는 가게가 있어요. 프런트에서 지도를 드릴 수 있습니다.',
    'Oui, il y en a un très populaire à 5 minutes à pied. Nous pouvons vous donner un plan à la réception.',
    'Sí, hay uno muy popular a 5 minutos a pie. Le podemos dar un mapa en recepción.',
    'Ja, ein beliebtes Lokal ist 5 Gehminuten entfernt. An der Rezeption bekommen Sie eine Karte.',
  )],
  ['g', p(
    'ありがとうございます！何時まで開いていますか？',
    'Thank you! Until what time is it open?',
    '谢谢！营业到几点？',
    '감사합니다! 몇 시까지 영업하나요?',
    "Merci ! Jusqu'à quelle heure est-il ouvert ?",
    '¡Gracias! ¿Hasta qué hora abre?',
    'Danke! Bis wann hat es geöffnet?',
  )],
  ['s', p(
    '22時までです。よい夜をお過ごしください。',
    'Until 10 p.m. Have a nice evening!',
    '营业到晚上10点。祝您晚上愉快！',
    '밤 10시까지입니다. 좋은 저녁 보내세요!',
    "Jusqu'à 22 h. Bonne soirée !",
    'Hasta las 22:00. ¡Que pase una buena noche!',
    'Bis 22 Uhr. Einen schönen Abend!',
  )],
];

const LATE_CHECKOUT = [
  ['g', p(
    '明日のチェックアウトを12時まで延ばせますか？',
    "Could we extend tomorrow's check-out to noon?",
    '明天可以延迟到12点退房吗？',
    '내일 체크아웃을 12시까지 연장할 수 있을까요?',
    'Pourrions-nous prolonger le départ de demain jusqu’à midi ?',
    '¿Podríamos retrasar la salida de mañana hasta las 12?',
    'Können wir morgen erst um 12 Uhr auschecken?',
  )],
  ['s', p(
    '承知しました。12時までのレイトチェックアウトを手配しました（追加料金なし）。',
    'Certainly. We have arranged a late check-out until 12:00 (no extra charge).',
    '好的，已为您安排延迟至12点退房（不收取额外费用）。',
    '알겠습니다. 12시까지 레이트 체크아웃을 준비했습니다 (추가 요금 없음).',
    'C’est noté : départ tardif jusqu’à 12 h, sans supplément.',
    'De acuerdo. Hemos preparado la salida tardía hasta las 12:00 (sin cargo adicional).',
    'Gerne. Wir haben einen späten Check-out bis 12 Uhr eingetragen (ohne Aufpreis).',
  )],
  ['g', p(
    '助かります、ありがとう！',
    "That's great, thank you!",
    '太好了，谢谢！',
    '정말 감사합니다!',
    'Super, merci beaucoup !',
    '¡Genial, muchas gracias!',
    'Super, vielen Dank!',
  )],
];

// Dernier message du client pas encore lu : la chambre montre un badge « non lu » côté staff.
const TAXI = [
  ['g', p(
    '明日の朝7時にタクシーを呼んでいただけますか？',
    'Could you call a taxi for 7 a.m. tomorrow?',
    '能帮我叫明天早上7点的出租车吗？',
    '내일 아침 7시에 택시를 불러 주실 수 있나요?',
    'Pourriez-vous nous appeler un taxi pour demain 7 h ?',
    '¿Podrían pedirnos un taxi para mañana a las 7?',
    'Könnten Sie uns für morgen um 7 Uhr ein Taxi rufen?',
  )],
];

const TATTOO = [
  ['g', p(
    'タトゥーがあっても大浴場に入れますか？',
    'Can I use the large bath if I have a tattoo?',
    '有纹身可以使用大浴场吗？',
    '타투가 있어도 대욕장을 이용할 수 있나요?',
    "Puis-je utiliser le grand bain si j'ai un tatouage ?",
    '¿Puedo usar el baño grande si tengo un tatuaje?',
    'Darf ich mit Tattoo das große Bad benutzen?',
  )],
  ['s', p(
    '大浴場はご遠慮いただいておりますが、貸切風呂ならご利用いただけます。アプリから予約できます。',
    'The large bath is not available, but you are welcome to use a private bath. You can book it in the app.',
    '大浴场无法使用，但可以使用包场浴池。可在应用中预约。',
    '대욕장은 이용하실 수 없지만 전세탕은 이용 가능합니다. 앱에서 예약하실 수 있어요.',
    "Le grand bain n'est pas possible, mais le bain privé l'est. Vous pouvez le réserver dans l'app.",
    'El baño grande no está disponible, pero puede usar un baño privado. Puede reservarlo en la app.',
    'Das große Bad ist leider nicht möglich, aber ein privates Bad schon. Sie können es in der App buchen.',
  )],
  ['g', p(
    'わかりました、予約してみます。',
    "Got it, I'll book it.",
    '明白了，我去预约。',
    '알겠습니다, 예약해 볼게요.',
    "D'accord, je vais réserver.",
    'Entendido, lo reservaré.',
    'Alles klar, ich buche es.',
  )],
];

export const THREADS = { RAMEN, LATE_CHECKOUT, TAXI, TATTOO };

// Commentaires du staff sur une chambre (écrits en japonais, la langue du staff par défaut).
export const COMMENTS = {
  cleaning: ['浴室の排水が少し遅いです。', '連泊のため、タオルのみ交換しました。', 'カーペットにシミあり。次回しっかり清掃。'],
  consumption: ['冷蔵庫：ビール2本、お茶1本', 'ミネラルウォーター2本使用', 'ミニバー：おつまみ1つ'],
  room: ['窓の網戸が外れかけています。', 'テレビのリモコンの電池を交換しました。', '加湿器を貸し出し中。', '電球が1つ切れています。設備担当に連絡済み。'],
};

// Commentaires de l'enquête de fin de séjour, avec la note « séjour » qui va avec.
export const SURVEY_COMMENTS = [
  {
    overall: 5,
    text: p(
      'スタッフの皆さんがとても親切でした。また来たいです。',
      'The staff were so kind. We would love to come back.',
      '工作人员非常亲切，我们还想再来。',
      '직원분들이 정말 친절했어요. 꼭 다시 오고 싶어요.',
      'Le personnel était très gentil. Nous reviendrons avec plaisir.',
      'El personal fue muy amable. Nos encantaría volver.',
      'Das Personal war sehr freundlich. Wir kommen gerne wieder.',
    ),
  },
  {
    overall: 5,
    text: p(
      'チャットで質問するとすぐに返事が来て、とても助かりました。',
      'The chat was really helpful: we always got a quick answer.',
      '聊天功能很有帮助，问题总能很快得到回复。',
      '채팅으로 물어보면 바로 답이 와서 정말 편했어요.',
      'Le chat nous a beaucoup aidés : la réponse arrivait toujours vite.',
      'El chat nos ayudó mucho: siempre respondían rápido.',
      'Der Chat war sehr hilfreich, die Antworten kamen immer schnell.',
    ),
  },
  {
    overall: 4,
    text: p(
      'お部屋はきれいでしたが、少し狭く感じました。',
      'The room was clean, but a little small.',
      '房间很干净，但是有点小。',
      '객실은 깨끗했지만 조금 좁았어요.',
      'La chambre était propre, mais un peu petite.',
      'La habitación estaba limpia, pero era algo pequeña.',
      'Das Zimmer war sauber, aber etwas klein.',
    ),
  },
  {
    overall: 4,
    text: p(
      '周辺のおすすめスポットの案内が役に立ちました。',
      'The list of places nearby was very useful.',
      '周边景点的介绍很有用。',
      '주변 관광지 안내가 도움이 됐어요.',
      'La liste des lieux à visiter autour était très utile.',
      'La lista de lugares cercanos fue muy útil.',
      'Die Liste der Sehenswürdigkeiten in der Nähe war sehr nützlich.',
    ),
  },
  {
    overall: 3,
    text: p(
      '朝食の時間がもう少し長いとうれしいです。',
      'It would be nice if breakfast lasted a bit longer.',
      '如果早餐时间能再长一点就好了。',
      '아침 식사 시간이 조금 더 길면 좋겠어요.',
      'Ce serait bien que le petit-déjeuner dure un peu plus longtemps.',
      'Sería bueno que el desayuno durara un poco más.',
      'Es wäre schön, wenn das Frühstück etwas länger ginge.',
    ),
  },
  {
    overall: 2,
    text: p(
      '夜、隣の部屋の音がうるさくてよく眠れませんでした。',
      'The room next door was noisy at night and we could not sleep well.',
      '晚上隔壁房间很吵，没睡好。',
      '밤에 옆방 소리가 시끄러워서 잘 못 잤어요.',
      'La chambre voisine était bruyante la nuit, nous avons mal dormi.',
      'La habitación de al lado hacía ruido por la noche y no dormimos bien.',
      'Das Nachbarzimmer war nachts laut, wir haben schlecht geschlafen.',
    ),
  },
];
