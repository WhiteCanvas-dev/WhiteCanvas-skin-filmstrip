// ── コマの帯と行の情報の読み込み ───────────────────────────────
// コマ（コンタクトシート）は api.media.getPreviewInfo、大きさ・日付・タグは api.media.getDetails（一括）で読む。
// 読むのは見えている行とその前後 1 画面だけ。スクロールが落ち着いてから読み、流している間は読まない

// 覚えておく件数の上限（古い順に捨てる）
const CACHE_MAX = 2000
// スクロールが止まってから読み始めるまで（ms）
const LOAD_DELAY = 150
// コマの情報を同時に読む数（1 件ごとに本体へ問い合わせるので絞る）
const PREVIEW_CONCURRENCY = 4

const previewCache = reactive(new Map())
const detailsCache = reactive(new Map())
// コマの生成の状態（'queued' = 作成中 / 'failed' = 作れなかった）
const genState = reactive(new Map())

function cachePut(map, key, value) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > CACHE_MAX) map.delete(map.keys().next().value)
}

let _loadTimer = null
function scheduleLoad() {
  clearTimeout(_loadTimer)
  _loadTimer = setTimeout(loadVisible, LOAD_DELAY)
}

let _previewQueue = []
let _previewRunning = 0
const _previewPending = new Set()
const _detailsPending = new Set()

function loadVisible() {
  if (provTotal.value === 0 || viewH.value === 0) return
  measureRating()
  const r = visibleRange()
  const screen = Math.max(1, r.last - r.first)
  const from = Math.max(0, r.first - screen)
  const to = Math.min(provTotal.value, r.last + screen)
  // 一覧そのもの（<media-provider> は 500 件ずつ読み、読み込み済みの範囲は頼み直さない）
  if (_requestItemRange) _requestItemRange(from, Math.max(from, to - 1))

  const needDetails = []
  const needPreview = []
  // 見えている行を先に、前後の行をあとに読む
  const order = []
  for (let i = r.first; i < r.last; i++) order.push(i)
  for (let i = r.last; i < to; i++) order.push(i)
  for (let i = r.first - 1; i >= from; i--) order.push(i)
  for (const i of order) {
    const item = itemAt(i)
    if (!item) continue
    const id = item.media_id
    if (!detailsCache.has(id) && !_detailsPending.has(id)) needDetails.push(id)
    if (!absentKind(item) && !previewCache.has(id) && !_previewPending.has(id)) needPreview.push(id)
  }

  if (needDetails.length > 0) {
    for (const id of needDetails) _detailsPending.add(id)
    api.media.getDetails(needDetails).then(function (list) {
      const got = new Set()
      for (const d of list || []) { cachePut(detailsCache, d.mediaId, d); got.add(d.mediaId) }
      // 返らなかった ID（消えたなど）も「読んだ」として覚える（頼み直しをくり返さない）
      for (const id of needDetails) if (!got.has(id)) cachePut(detailsCache, id, { mediaId: id, fileSize: null, mtime: null, importedAt: null, tags: [] })
    }).catch(function (e) {
      console.error('[skin-filmstrip] 行の情報を読めませんでした:', e)
    }).then(function () {
      for (const id of needDetails) _detailsPending.delete(id)
    })
  }

  // 前に積んだ分は捨てる（もう見えていない行を読みに行かない）
  for (const id of _previewQueue) _previewPending.delete(id)
  _previewQueue = needPreview
  for (const id of needPreview) _previewPending.add(id)
  pumpPreview()
}

function pumpPreview() {
  while (_previewRunning < PREVIEW_CONCURRENCY && _previewQueue.length > 0) {
    const id = _previewQueue.shift()
    _previewRunning++
    api.media.getPreviewInfo(id).then(function (info) {
      // startSec はサムネイルの位置（秒）。画像から選んだサムネイルでは動画の位置を持たない（null）
      cachePut(previewCache, id, { frames: (info && info.frames) || [], playable: !!(info && info.playable), startSec: info && typeof info.startSec === 'number' ? info.startSec : null })
      // コマができていれば、作成中・失敗の印は要らない
      if (info && info.frames && info.frames.length > 0) genState.delete(id)
    }).catch(function () {
      cachePut(previewCache, id, { frames: [], playable: false })
    }).then(function () {
      _previewPending.delete(id)
      _previewRunning--
      pumpPreview()
    })
  }
}

function reloadPreview(mediaId) {
  if (_previewPending.has(mediaId)) return
  _previewPending.add(mediaId)
  _previewQueue.unshift(mediaId)
  pumpPreview()
}

// ── コマを作る ─────────────────────────────────────────────────
// 作るのは利用者がボタンを押したときだけ（生成は重い。開いただけで全部の動画を積まない）
const notice = ref('')
let _noticeTimer = null
function showNotice(text) {
  notice.value = text
  clearTimeout(_noticeTimer)
  _noticeTimer = setTimeout(function () { notice.value = '' }, 6000)
}

function generateFor(ids) {
  if (ids.length === 0) return
  for (const id of ids) genState.set(id, 'queued')
  api.thumb.generateContactSheet(ids).then(function (res) {
    if (!res || !res.available) {
      for (const id of ids) genState.delete(id)
      showNotice(tr('unavailable'))
    }
  }).catch(function (e) {
    for (const id of ids) genState.set(id, 'failed')
    console.error('[skin-filmstrip] 生成を頼めませんでした:', e)
  })
}

function onGenerateClick(row) {
  if (!row.item) return
  selectRow(row.index)
  generateFor([row.item.media_id])
}

// いま見えている行のうち、コマが無くて作れるもの
const missingVisible = computed(function () {
  provTick.value
  const r = visibleRange()
  const ids = []
  for (let i = r.first; i < r.last; i++) {
    const item = itemAt(i)
    if (!item || absentKind(item)) continue
    const info = previewCache.get(item.media_id)
    if (info && info.frames.length === 0 && genState.get(item.media_id) !== 'queued') ids.push(item.media_id)
  }
  return ids
})
function onGenerateVisible() {
  generateFor(missingVisible.value.slice())
}

// できあがりの知らせ。自分が頼んだ分だけでなく、右クリックの再生成・自動生成の分も届く
api.events.onPreviewGenerated(function (p) {
  if (!p || p.kind !== 'contactSheet') return
  if (!p.success) {
    if (genState.has(p.mediaId)) genState.set(p.mediaId, 'failed')
    return
  }
  // 覚えている行だけ読み直す（見たことのない行は、見えたときに読む）
  if (previewCache.has(p.mediaId) || genState.has(p.mediaId)) reloadPreview(p.mediaId)
  if (modal.open && modal.mediaId === p.mediaId) loadModalFrames(p.mediaId)
}).catch(function () {})

// タグ・評価・見た記録が変わったら、覚えている分を合わせる
api.events.onMediaTagsChanged(function (p) {
  if (!p || p.bulk || !p.mediaId) {
    detailsCache.clear()
  } else {
    detailsCache.delete(p.mediaId)
  }
  scheduleLoad()
}).catch(function () {})
api.events.onTagUpdated(function () {
  detailsCache.clear()
  scheduleLoad()
}).catch(function () {})
api.events.onMediaRatingChanged(function (p) {
  if (!p || !p.mediaId) return
  const arr = provItems.value || []
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].media_id === p.mediaId) { arr[i].rating = p.rating; break }
  }
  if (modal.open && modal.mediaId === p.mediaId && modal.meta) modal.meta.rating = p.rating
  provTick.value++
}).catch(function () {})
api.events.onMediaViewed(function (p) {
  if (!p || !p.mediaId) return
  const arr = provItems.value || []
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] && arr[i].media_id === p.mediaId) {
      arr[i].view_count = p.viewCount
      arr[i].last_viewed_at = p.lastViewedAt
      break
    }
  }
  provTick.value++
}).catch(function () {})

// ── コマに乗せたときの再生 ─────────────────────────────────────
// 乗せたらすぐ、そのコマの位置から 5 秒を無音でくり返す（<preview-clip>。待たない: ユーザーと決めた）。
// 離したら・一覧をスクロールしたらやめる（スクロール中にカーソルの下を通り過ぎた行は流さない）
const hover = reactive({ id: null, timeSec: null })

function onFrameEnter(row, timeSec) {
  if (skinSettings.hover_play === false || !row.item || row.absent) return
  // つかんで動かしている間・慣性で流れている間は流さない
  if ((_drag && _drag.moved) || _momentum) return
  hover.id = row.item.media_id
  hover.timeSec = timeSec
}
function onFrameLeave() {
  clearHover()
}
function clearHover() {
  if (hover.id !== null) { hover.id = null; hover.timeSec = null }
}

// ── 帯を横に送る ──────────────────────────────────────────────
// コマが帯の枠より多い動画は、間引かずに全部並べて横に送る（Shift + ホイール・横のホイール・両端の矢印）。
// 縦のホイールは一覧のスクロールのまま。送った位置は行が見えている間だけ覚える（行の要素が消えたら先頭に戻る）。
// 画面が覚えるのは「左端にいるか・右端にいるか」だけで、変わったときだけ書く。
// 送るたびに位置を書くと、そのたびにスキンの画面全体を描き直して、1 フレームが 16ms から 74ms に延びていた
const stripEdge = reactive(new Map())

function onStripScroll(row, ev) {
  const el = ev.target
  const atStart = el.scrollLeft <= 1
  const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 1
  const cur = stripEdge.get(row.id)
  if (cur && cur.atStart === atStart && cur.atEnd === atEnd) return
  stripEdge.set(row.id, { atStart: atStart, atEnd: atEnd })
}
function canSlide(row, dir) {
  if (!row.overflow) return false
  const e = stripEdge.get(row.id)
  if (dir < 0) return !!e && !e.atStart
  return !e || !e.atEnd
}
// つかんで動かす。押しただけ（4px 未満）ならクリック・ダブルクリックのまま（選ぶ・再生）で、動かしたときだけ送る。
// ポインタを掴むのは動き始めてから（押した時点で掴むと、ただのクリックが帯の箱に届いて、コマのダブルクリックが効かなくなる）
const DRAG_THRESHOLD = 4
let _drag = null

// ── ほかのアプリへのドラッグ ───────────────────────────────────
// 押したまま動かしたら、動画のファイルを OS のドラッグとして渡す（離すまでマウスは OS が受け持つ）。
// 送れる帯では横の動きは帯を送るのに使うので、帯の外（上下）へ引き出したときにファイルのドラッグに切り替える
const FILE_DRAG_THRESHOLD = 6
let _fileDrag = null

function onFilePointerDown(mediaId, ev) {
  if (ev.button !== 0 || ev.pointerType === 'touch' || !mediaId) return
  if (ev.target.closest('button')) return
  stopFileDragWatch()
  _fileDrag = { id: mediaId, x: ev.clientX, y: ev.clientY }
  window.addEventListener('pointermove', onFileDragMove)
  window.addEventListener('pointerup', stopFileDragWatch)
  window.addEventListener('pointercancel', stopFileDragWatch)
}
function onFileDragMove(ev) {
  if (!_fileDrag) return
  if ((ev.buttons & 1) === 0) { stopFileDragWatch(); return }
  if (Math.hypot(ev.clientX - _fileDrag.x, ev.clientY - _fileDrag.y) < FILE_DRAG_THRESHOLD) return
  const id = _fileDrag.id
  stopFileDragWatch()
  startFileDrag(id)
}
function stopFileDragWatch() {
  _fileDrag = null
  window.removeEventListener('pointermove', onFileDragMove)
  window.removeEventListener('pointerup', stopFileDragWatch)
  window.removeEventListener('pointercancel', stopFileDragWatch)
}
function startFileDrag(mediaId) {
  clearHover()
  api.media.startDrag(targetsOf(mediaId)).catch(function (e) {
    console.error('[skin-filmstrip] ドラッグを始められませんでした:', e)
  })
}

function onTrackPointerDown(row, ev) {
  if (ev.button !== 0) return
  if (!row.overflow) { onFilePointerDown(row.id, ev); return }
  const el = ev.currentTarget
  // 慣性で流れている帯を押したら、そこで止める（つかみ直す）
  stopMomentum()
  _drag = { el: el, id: row.id, pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY, left: el.scrollLeft, moved: false, samples: [] }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragEnd)
}
function onDragMove(ev) {
  if (!_drag || ev.pointerId !== _drag.pointerId) return
  const dx = ev.clientX - _drag.x
  if (pulledOut(ev, dx)) {
    const id = _drag.id
    endTrackDrag()
    startFileDrag(id)
    return
  }
  if (!_drag.moved) {
    if (Math.abs(dx) < DRAG_THRESHOLD) return
    _drag.moved = true
    try { _drag.el.setPointerCapture(_drag.pointerId) } catch (e) { /* 掴めなくても動かせる */ }
    _drag.el.classList.add('fs-strip__track--dragging')
    clearHover()
  }
  // 離したときの速さを出すために、最近の位置を覚えておく
  const now = performance.now()
  _drag.samples.push({ t: now, x: ev.clientX })
  while (_drag.samples.length > 2 && now - _drag.samples[0].t > VELOCITY_WINDOW) _drag.samples.shift()
  // 位置はフレームごとに 1 回だけ書く（マウスの知らせは 1 フレームに何度も来る）
  _drag.target = _drag.left - dx
  if (!_drag.raf) {
    const d = _drag
    d.raf = requestAnimationFrame(function () {
      d.raf = 0
      d.el.scrollLeft = d.target
    })
  }
}
// 帯から上下に引き出したか。送り始める前なら縦の動きが勝っていれば、送っている最中なら帯の外に出たら切り替える
function pulledOut(ev, dx) {
  if (!_drag.moved) {
    const dy = Math.abs(ev.clientY - _drag.y)
    return dy >= FILE_DRAG_THRESHOLD && dy > Math.abs(dx)
  }
  const r = _drag.el.getBoundingClientRect()
  return ev.clientY < r.top - FILE_DRAG_THRESHOLD || ev.clientY > r.bottom + FILE_DRAG_THRESHOLD
}
function onDragEnd(ev) {
  if (!_drag || (ev && ev.pointerId !== _drag.pointerId)) return
  const d = endTrackDrag()
  if (!d.moved) return
  // 動かしたあとに来るクリックは捨てる（離した所の行を選び直さない）
  const swallow = function (e) { e.stopPropagation(); e.preventDefault() }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(function () { window.removeEventListener('click', swallow, { capture: true }) }, 0)
  startMomentum(d.el, releaseVelocity(d.samples))
}
// 帯をつかむのをやめる（見張りを外し、掴んだポインタを離す）。やめたときの状態を返す
function endTrackDrag() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
  const d = _drag
  _drag = null
  // 待っている最後の位置を書いてから終える
  if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; d.el.scrollLeft = d.target }
  if (d.moved) {
    d.el.classList.remove('fs-strip__track--dragging')
    try { d.el.releasePointerCapture(d.pointerId) } catch (e) { /* もう離れている */ }
  }
  return d
}

// ── 慣性 ───────────────────────────────────────────────────────
// 離したときの速さで流し、だんだん遅くして止める（速さは時間とともに指数で減る。端に着いたら止める）。
// 離す前に止めていた（最後の動きから 60ms 以上たった）ときは流さない。動きを減らす設定の人には流さない
const VELOCITY_WINDOW = 100   // 速さを出すのに使う、離す直前の時間（ms）
const MOMENTUM_TAU = 325      // 速さが 1/e になるまでの時間（ms）
const MOMENTUM_MAX_V = 6      // 速さの上限（px/ms）
const MOMENTUM_MIN_V = 0.02   // これより遅くなったら止める（px/ms）
let _momentum = null

function releaseVelocity(samples) {
  if (!samples || samples.length < 2) return 0
  const last = samples[samples.length - 1]
  if (performance.now() - last.t > 60) return 0
  const first = samples[0]
  const dt = last.t - first.t
  if (dt <= 0) return 0
  // 指の動きと帯の送りは逆向き（左へ引くと右のコマが出る）
  const v = -(last.x - first.x) / dt
  return Math.max(-MOMENTUM_MAX_V, Math.min(MOMENTUM_MAX_V, v))
}

function startMomentum(el, v) {
  stopMomentum()
  if (Math.abs(v) < MOMENTUM_MIN_V * 5) return
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const m = { el: el, v: v, pos: el.scrollLeft, last: performance.now(), raf: 0 }
  _momentum = m
  const step = function (now) {
    if (_momentum !== m) return
    const dt = Math.min(64, now - m.last)
    m.last = now
    m.pos += m.v * dt
    m.v *= Math.exp(-dt / MOMENTUM_TAU)
    const max = el.scrollWidth - el.clientWidth
    if (m.pos <= 0 || m.pos >= max) m.pos = Math.max(0, Math.min(max, m.pos))
    el.scrollLeft = m.pos
    if (Math.abs(m.v) < MOMENTUM_MIN_V || m.pos <= 0 || m.pos >= max || !el.isConnected) { _momentum = null; return }
    m.raf = requestAnimationFrame(step)
  }
  m.raf = requestAnimationFrame(step)
}

function stopMomentum() {
  if (!_momentum) return
  cancelAnimationFrame(_momentum.raf)
  _momentum = null
}
// 帯の上でホイールを回した（Shift + ホイールなど）ら、慣性は止める
function onTrackWheel() {
  stopMomentum()
}

// 1 回で枠の幅の 1 つ手前まで送る（前の画面の端の 1 コマを残して、どこから続くかが分かるように）
function slideStrip(row, dir, ev) {
  const strip = ev.currentTarget.parentElement.querySelector('.fs-strip__track')
  if (!strip) return
  stopMomentum()
  const step = Math.max(frameW.value, strip.clientWidth - frameW.value)
  strip.scrollBy({ left: dir * step, behavior: 'smooth' })
}
function isHovering(row, timeSec) {
  return hover.id !== null && row.id === hover.id && hover.timeSec === timeSec
}
