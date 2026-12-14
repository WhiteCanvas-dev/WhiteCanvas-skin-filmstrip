// ── 詳細のモーダル ─────────────────────────────────────────────
// 行の右側（名前と情報）をクリックするか、行を選んで I で開く。大きなプレビュー・すべてのコマ・情報を出し、
// 評価（★）とタグはここで変えられる（Skin が変えられるのは評価とタグの付け外しだけ）。
// 外側のクリック・Esc・✕ で閉じる。↑ ↓ で前後の動画へ移る

const modal = reactive({ open: false, index: -1, mediaId: null, item: null, meta: null, ext: [], loading: false, frames: [], startSec: null })
let _modalSeq = 0

function openModal(index) {
  const item = itemAt(index)
  if (!item) return
  const seq = ++_modalSeq
  clearHover()
  modal.open = true
  modal.index = index
  modal.mediaId = item.media_id
  modal.item = item
  modal.meta = null
  modal.ext = []
  modal.loading = true
  modal.startSec = null
  const cached = previewCache.get(item.media_id)
  modal.frames = cached ? cached.frames : []
  // 本体の情報と、Extension が持っている情報（右パネルの各 Extension の欄と同じ名前・整形した値。T288）。
  // Extension を足せばその情報もここに出る。右パネルに HTML で描く欄（AI のプロンプトなど）は Skin には渡らない
  Promise.all([
    api.media.getMetadata(item.media_id),
    api.media.getExtInfo(item.media_id).catch(function () { return [] }),
  ]).then(function (r) {
    if (seq !== _modalSeq) return
    modal.meta = r[0]
    modal.ext = r[1] || []
    modal.loading = false
  }).catch(function (e) {
    if (seq !== _modalSeq) return
    modal.loading = false
    console.error('[skin-filmstrip] 情報を読めませんでした:', e)
  })
  if (!cached && !absentKind(item)) loadModalFrames(item.media_id)
}

function loadModalFrames(mediaId) {
  api.media.getPreviewInfo(mediaId).then(function (info) {
    if (!modal.open || modal.mediaId !== mediaId) return
    modal.frames = (info && info.frames) || []
  }).catch(function () {})
}

function closeModal() {
  _modalSeq++
  modal.open = false
  modal.mediaId = null
  modal.item = null
  modal.meta = null
  modal.frames = []
  focusRoot()
}

function modalStep(delta) {
  const to = modal.index + delta
  if (to < 0 || to >= provTotal.value || !itemAt(to)) return
  selectRow(to)
  openModal(to)
}

// モーダルのコマ: クリックでその位置からプレビュー（もう一度押すとサムネイルの位置へ戻す）・ダブルクリックでその位置から再生
function onModalFrameClick(frame) {
  modal.startSec = modal.startSec === frame.timeSec ? null : frame.timeSec
}
function onModalFrameDblClick(frame) {
  openRow(modal.index, frame.timeSec)
}
// モーダルのパスを押したら、ファイルの場所をエクスプローラーで開く（そのファイルを選んだ状態）
function onModalRowAction(r) {
  if (r.action !== 'reveal' || !modal.mediaId) return
  api.media.reveal(modal.mediaId).catch(function (e) {
    console.error('[skin-filmstrip] reveal', e)
    showNotice(tr('modal.revealFailed'))
  })
}
function onModalPlay() {
  openRow(modal.index, typeof modal.startSec === 'number' ? modal.startSec : undefined)
}
function onModalRating(rating) {
  if (modal.meta) modal.meta.rating = rating
  if (modal.item) modal.item.rating = rating
  provTick.value++
}
function modalGenState() {
  return modal.mediaId ? genState.get(modal.mediaId) || null : null
}
function onModalGenerate() {
  if (modal.mediaId) generateFor([modal.mediaId])
}

// 出す項目を節ごとに組み立てる。値の無い項目と、項目が 1 つも無い節は出さない
function modalSections() {
  const m = modal.meta
  const item = modal.item
  if (!m || !item) return []
  const row = function (key, value) {
    return value === null || value === undefined || value === '' ? null : { label: tr('modal.' + key), value: String(value) }
  }
  const sections = [
    {
      id: 'basic',
      title: tr('modal.basic'),
      rows: [
        row('filename', m.filename),
        row('resolution', m.width && m.height ? m.width + ' × ' + m.height : null),
        row('duration', m.duration_ms ? formatDuration(m.duration_ms) : null),
        row('size', m.file_size ? formatBytes(m.file_size) : null),
        row('mtime', formatDateTime(m.mtime)),
        row('imported', formatDateTime(m.imported_at)),
        // 見ていない動画でも行は出す（「—」と 0 回）。行の「視聴 —」と合わせる
        row('lastViewed', item.last_viewed_at ? formatDateTime(item.last_viewed_at) : '—'),
        row('viewCount', item.view_count > 0 ? item.view_count : 0),
        // パスは押すとエクスプローラーで場所を開く（不在のファイルは開けないので、ただの文字）
        m.full_path ? Object.assign(row('path', m.full_path), { action: modal.item && absentKind(modal.item) ? null : 'reveal' }) : null,
      ],
    },
    {
      id: 'video',
      title: tr('modal.video'),
      rows: [
        row('codec', m.codec),
        row('frameRate', m.frame_rate ? (Math.round(m.frame_rate * 100) / 100) + ' fps' : null),
        row('bitrate', m.video_bitrate_kbps ? m.video_bitrate_kbps + ' kbps' : null),
        row('audio', m.audio_codec),
      ],
    },
  ]
  for (const ext of modal.ext) {
    sections.push({
      id: 'ext:' + ext.extensionId,
      title: ext.name,
      rows: (ext.fields || []).filter(function (f) { return f.value !== '' && f.value !== null && f.value !== undefined }).map(function (f) { return { label: f.label, value: String(f.value) } }),
    })
  }
  return sections
    .map(function (s) { return { id: s.id, title: s.title, rows: s.rows.filter(Boolean) } })
    .filter(function (s) { return s.rows.length > 0 })
}
