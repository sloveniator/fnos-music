package com.gusi.music.local.ui

import android.graphics.Bitmap
import android.view.LayoutInflater
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.gusi.music.local.databinding.ItemCollectionBinding
import com.gusi.music.local.util.CoverLoader

/** 歌单广场封面卡片：grid=true 时撑满网格列宽，false 时保持横向滑动固定宽度。 */
class CollectionCardAdapter(
    private val items: List<CollectionItem>,
    private val onClick: (Int) -> Unit,
    private val grid: Boolean = false,
) : RecyclerView.Adapter<CollectionCardAdapter.VH>() {

    data class CollectionItem(val title: String, val sub: String, val cover: Bitmap? = null, val coverUrl: String = "")

    inner class VH(val binding: ItemCollectionBinding) : RecyclerView.ViewHolder(binding.root)

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val vh = VH(ItemCollectionBinding.inflate(LayoutInflater.from(parent.context), parent, false))
        if (grid) {
            vh.binding.root.layoutParams = RecyclerView.LayoutParams(
                RecyclerView.LayoutParams.MATCH_PARENT, RecyclerView.LayoutParams.WRAP_CONTENT
            ).apply {
                val gap = (6 * parent.resources.displayMetrics.density).toInt()
                setMargins(gap, 0, gap, gap * 2)
            }
        }
        return vh
    }

    private val enteredPositions = mutableSetOf<Int>()

    override fun onBindViewHolder(holder: VH, position: Int) {
        if (enteredPositions.add(position)) Motion.itemEnter(holder.binding.root, position)
        Motion.pressable(holder.binding.root)
        val item = items[position]
        holder.binding.collectionTitle.text = item.title
        holder.binding.collectionSub.text = item.sub
        if (item.coverUrl.isNotBlank()) CoverLoader.bindSquareUrl(holder.binding.collectionCover, item.coverUrl, item.title)
        else if (item.cover != null) holder.binding.collectionCover.setImageBitmap(item.cover)
        else CoverLoader.bindSquareUrl(holder.binding.collectionCover, "", item.title)
        holder.binding.root.setOnClickListener { onClick(position) }
    }

    override fun getItemCount(): Int = items.size
}
