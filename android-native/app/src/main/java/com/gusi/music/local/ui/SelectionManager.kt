package com.gusi.music.local.ui

/** 多选状态持有者：/detail 与 /songs 共用，保证勾选集合与选择态同步。 */
class SelectionManager(
    private val onUpdate: (enabled: Boolean, selected: Set<Long>) -> Unit,
) : SelectionHost {

    override var selectionEnabled: Boolean = false
        private set

    override var selectedIds: Set<Long> = emptySet()
        private set

    override fun onToggleSelect(id: Long) {
        if (!selectionEnabled) return
        selectedIds = if (selectedIds.contains(id)) selectedIds - id else selectedIds + id
        notifyUpdate()
    }

    override fun onEnterSelect(id: Long) {
        selectionEnabled = true
        if (id > 0) selectedIds = selectedIds + id
        notifyUpdate()
    }

    fun enter(id: Long? = null) {
        selectionEnabled = true
        if (id != null && id > 0) selectedIds = selectedIds + id
        notifyUpdate()
    }

    fun setSelection(ids: Set<Long>) {
        selectedIds = ids.toSet()
        notifyUpdate()
    }

    fun selectAll(ids: Collection<Long>) {
        selectedIds = ids.toSet()
        notifyUpdate()
    }

    fun clear() {
        selectedIds = emptySet()
        notifyUpdate()
    }

    fun exit() {
        selectionEnabled = false
        selectedIds = emptySet()
        notifyUpdate()
    }

    private fun notifyUpdate() = onUpdate(selectionEnabled, selectedIds)
}
