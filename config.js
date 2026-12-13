window.TORGO_CONFIG = {
  supabaseUrl: 'https://ulkjgiwtkvjvfbhqjxwp.supabase.co',
  anonKey: 'sb_publishable_PEGn77nm_hRcEhqNU0asCg_8aah7Xzt'
};

/* إعدادات الاتصال للمكالمات (WebRTC) — كل حاجة في مكان واحد.
   STUN بس دلوقتي. لما نضيف سيرفر TURN، ضيفه هنا وخلاص: منطق المكالمة
   في app.js بيقرا من window.TORGO_ICE ومش محتاج أي تعديل.
   مثال:
   ,{ urls: 'turn:turn.example.com:3478', username: 'user', credential: 'pass' } */
window.TORGO_ICE = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};
