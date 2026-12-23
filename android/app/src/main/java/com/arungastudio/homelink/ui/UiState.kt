package com.arungastudio.homelink.ui

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Error(val message: String, val code: String = "unknown") : UiState<Nothing>
    data class Ready<T>(val data: T, val cachedAt: Long? = null) : UiState<T>
}
