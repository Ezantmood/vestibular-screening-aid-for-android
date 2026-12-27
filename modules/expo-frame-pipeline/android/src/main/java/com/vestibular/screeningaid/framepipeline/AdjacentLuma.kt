package com.vestibular.screeningaid.framepipeline

import kotlin.math.abs

/** One comparison per decoded interval. Keep missing images in place so
 * runs cannot bridge a gap, including multiple consecutive missing images. */
internal class AdjacentLuma {
  private var first = true
  private var previous: FloatArray? = null
  private val differences = mutableListOf<Double>()
  val values: List<Double> get() = differences

  fun add(grid: FloatArray?) {
    val old = previous
    if (!first) {
      if (old == null || grid == null || grid.isEmpty() || old.size != grid.size) {
        differences.add(-1.0)
      } else {
        var sum = 0.0
        for (i in old.indices) sum += abs(old[i] - grid[i])
        differences.add(sum / old.size)
      }
    }
    previous = grid
    first = false
  }
}
