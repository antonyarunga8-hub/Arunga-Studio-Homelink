package com.arungastudio.homelink.ui

import com.arungastudio.homelink.data.api.ApiException

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Error(val message: String, val code: String = "unknown") : UiState<Nothing>
    /** [refreshError] is set when newer data could not be loaded, so [data] may be out of date. */
    data class Ready<T>(val data: T, val cachedAt: Long? = null, val refreshError: String? = null) : UiState<T>
}

/** Keeps what is on screen (marked as not refreshed), unless access to it was lost. */
fun <T> UiState<T>.afterFailure(e: ApiException): UiState<T> =
    if (this is UiState.Ready && e.status != 403 && e.status != 404) copy(refreshError = e.message) else UiState.Error(e.message, e.code)
