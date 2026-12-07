/* SINGLE SOURCE OF TRUTH for notification text.
 *
 * Plain JS on purpose: this same file is read by the service worker (via
 * workbox importScripts, where `self` is the worker) and by the page (via a
 * deferred <script> in index.html, where `self` is window). Keeping one copy
 * means the notification she gets with the app closed can never drift from the
 * one the app shows when it's open.
 *
 * Privacy: the push payload carries only an opaque { code }. Every word below is
 * resolved ON HER DEVICE, so her phase, dates and symptoms never reach a server.
 * That is also why the text is generic-by-phase rather than personalised.
 */
self.CICLO_TEXT = {
  period_tomorrow: {
    title: 'Seu período chega amanhã 💜',
    body: 'Pela sua média, a menstruação deve começar amanhã. Que tal já deixar o que você precisa à mão?',
  },
  period_today: {
    title: 'Fase menstrual 🩸',
    body: 'Seu período pode começar hoje. Nesta fase é comum sentir cólicas, cansaço, dor lombar e mais vontade de recolher. Descanso, água e ferro ajudam.',
  },
  fase_folicular: {
    title: 'Fase folicular 🌱',
    body: 'Os hormônios começam a subir e a energia volta. É comum sentir mais disposição, pele mais viçosa, foco e otimismo. Boa fase para treinar e começar coisas.',
  },
  fertile_start: {
    title: 'Janela fértil 🌸',
    body: 'Seus dias mais férteis começam por volta de hoje. Pode notar o muco mais transparente e elástico, e a libido subindo.',
  },
  ovulation: {
    title: 'Fase ovulatória ✨',
    body: 'Ovulação prevista para hoje — o pico de energia do ciclo. É comum sentir uma leve dor pélvica de um lado, seios sensíveis e muita disposição.',
  },
  mood_heads_up: {
    title: 'Fase lútea 🌙',
    body: 'Começa a fase em que a TPM pode aparecer. É comum sentir inchaço, seios sensíveis, desejo por doce, irritabilidade e oscilações de humor. Seja gentil com você.',
  },
  log_daily: {
    title: 'Como você está hoje? 📝',
    body: 'Um toque para registrar humor e sintomas. É isso que deixa as previsões cada vez mais suas.',
  },
  teste: {
    title: 'Ciclo 💜',
    body: 'As notificações estão funcionando! Você será avisada em cada fase do ciclo.',
  },
}
