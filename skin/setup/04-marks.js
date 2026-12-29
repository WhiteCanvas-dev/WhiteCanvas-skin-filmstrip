// ── 複数の選択（印） ───────────────────────────────────────────
// 印はメディアの ID で持つ（並びが変わっても、印を付けたものが入れ替わらないように）。
// 印を付けると、右クリックのメニューとほかのアプリへのドラッグがまとめて効く
const marks = ref(new Set())
const markCount = computed(function () { return marks.value.size })
// 範囲選択の起点の行（最後に印を付けた・選んだ行）
let _markAnchor = -1
let _markSeq = 0
// 一度に範囲で選べる行の数。間の行を読み込んでから印を付けるので、上限を置く
const MARK_RANGE_MAX = 5000
const MARK_LOAD_TIMEOUT = 15000

function isMarked(id) { return !!id && marks.value.has(id) }
function clearMarks() {
  _markSeq++
  _markAnchor = -1
  if (marks.value.size > 0) marks.value = new Set()
}
// 押したボタンは消えるので、キー操作が続けて効くようにフォーカスを一覧へ戻す
function onMarksClear() {
  clearMarks()
  focusRoot()
}
// 今の一覧の全部に印を付ける。一覧は見えている所しか読み込んでいないので、ID だけを取る
function onMarkAll() {
  focusRoot()
  if (!_loadAllIds) return
  const seq = ++_markSeq
  _loadAllIds().then(function (ids) {
    // 待っている間に選び直した・検索を変えたら捨てる
    if (seq === _markSeq) marks.value = new Set(ids)
  }).catch(function (e) {
    console.error('[skin-filmstrip] 全件の ID を取れませんでした:', e)
    showNotice(tr('markAllFailed'))
  })
}
// 今の一覧の全部に付いていれば外し、そうでなければ全部に付ける
function onMarkToggleAll() {
  if (markCount.value === 0 || !_loadAllIds) { onMarkAll(); return }
  const seq = ++_markSeq
  _loadAllIds().then(function (ids) {
    if (seq !== _markSeq) return
    if (ids.length > 0 && ids.every(isMarked)) clearMarks()
    else marks.value = new Set(ids)
  }).catch(function (e) {
    console.error('[skin-filmstrip] 全件の ID を取れませんでした:', e)
    showNotice(tr('markAllFailed'))
  })
}
// キーコンフィグのマークの操作（本体 0.1.10 から）
api.events.onMarkCommand(function (command) {
  if (command === 'all') onMarkAll()
  else if (command === 'none') clearMarks()
  else onMarkToggleAll()
}).catch(function () {})
// 右クリック・ドラッグの対象。印の付いたものの上なら印の全部、そうでなければその 1 件
function targetsOf(id) {
  return isMarked(id) ? Array.from(marks.value) : [id]
}

function toggleMark(index) {
  const item = itemAt(index)
  if (!item) return
  _markSeq++
  const next = new Set(marks.value)
  if (!next.delete(item.media_id)) next.add(item.media_id)
  marks.value = next
  _markAnchor = index
}

// from〜to の行に印を足す。まだ読み込んでいない行があれば、読み込みを待ってから付ける
function markRange(from, to) {
  let a = Math.max(0, Math.min(from, to))
  let b = Math.min(provTotal.value - 1, Math.max(from, to))
  if (b - a + 1 > MARK_RANGE_MAX) {
    // 起点の側から数えて上限まで
    if (from <= to) b = a + MARK_RANGE_MAX - 1
    else a = b - MARK_RANGE_MAX + 1
    showNotice(tr('markLimit', { max: MARK_RANGE_MAX }))
  }
  const seq = ++_markSeq
  const list = provItems.value
  const started = Date.now()
  if (_requestItemRange) _requestItemRange(a, b)
  const apply = function () {
    // 待っている間に選び直した・一覧が入れ替わったら捨てる
    if (seq !== _markSeq || list !== provItems.value) return
    const next = new Set(marks.value)
    let missing = false
    for (let i = a; i <= b; i++) {
      const item = itemAt(i)
      if (item) next.add(item.media_id)
      else missing = true
    }
    if (missing && Date.now() - started < MARK_LOAD_TIMEOUT) { setTimeout(apply, 80); return }
    marks.value = next
    if (missing) showNotice(tr('markIncomplete'))
  }
  apply()
}

// 修飾キーつきのクリック。印の操作として扱ったら true（呼び出し側は、ふつうのクリックの動きをしない）
function markClick(index, ev) {
  const ctrl = ev.ctrlKey || ev.metaKey
  if (!ctrl && !ev.shiftKey) return false
  const cur = selected.value
  // 最初の印のときは、選んでいた行も一緒に入れる（デフォルト表示と同じ）
  if (marks.value.size === 0 && cur >= 0 && cur !== index) {
    if (ctrl && !ev.shiftKey) toggleMark(cur)
    else _markAnchor = cur
  }
  if (ev.shiftKey) markRange(_markAnchor >= 0 ? _markAnchor : index, index)
  else toggleMark(index)
  if (_markAnchor < 0) _markAnchor = index
  selectRow(index)
  return true
}

// 一覧が読み直されたら、無くなったもの（ゴミ箱へ移した・記録を消した）の印を外す。
// 残したままだと、次の操作が見えていないものに効く
let _pruneTimer = null
watch(provItems, function () {
  _markAnchor = selected.value
  if (marks.value.size === 0) return
  clearTimeout(_pruneTimer)
  _pruneTimer = setTimeout(function () {
    const seq = _markSeq
    aliveMarks(Array.from(marks.value)).then(function (alive) {
      if (seq !== _markSeq) return
      if (alive.size !== marks.value.size) marks.value = alive
    }).catch(function () {})
  }, 200)
})
// 記録が残っているものだけを返す。「全て選択」のあとは何十万件にもなるので、多いときは
// 今の一覧にあるかを ID だけで見て、無いものだけを引く
const PRUNE_DIRECT_MAX = 500
function aliveMarks(ids) {
  const byIds = function (list) {
    if (list.length === 0) return Promise.resolve([])
    return api.media.getByIds(list).then(function (items) { return items.map(function (i) { return i.media_id }) })
  }
  if (ids.length <= PRUNE_DIRECT_MAX || !_loadAllIds) return byIds(ids).then(function (a) { return new Set(a) })
  return _loadAllIds().then(function (all) {
    const listed = new Set(all)
    const rest = ids.filter(function (id) { return !listed.has(id) })
    return byIds(rest).then(function (kept) {
      return new Set(ids.filter(function (id) { return listed.has(id) }).concat(kept))
    })
  })
}
