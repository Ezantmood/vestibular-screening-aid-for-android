package com.vestibular.screeningaid.framepipeline

/** Life of one local decode. A cancelled task stays cancelled after resume.
 * The next inspection needs a new file and a new user action. */
internal class SourceInspection {
  @Volatile private var owner: Any? = null
  @Volatile private var active = true

  @Synchronized fun begin(): () -> Boolean {
    check(active)
    val token = Any()
    owner = token
    return { owner !== token || !active }
  }

  @Synchronized fun cancel() {
    owner = null
  }

  @Synchronized fun foreground(value: Boolean) {
    active = value
    if (!value) cancel()
  }
}
