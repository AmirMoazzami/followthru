package com.advizion.followthru.wear.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.Icon
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.advizion.followthru.wear.PairingUiState
import com.advizion.followthru.wear.R
import com.advizion.followthru.wear.ui.theme.Brand

@Composable
fun PairingScreen(state: PairingUiState, onRetry: () -> Unit) {
    when (state) {
        PairingUiState.Starting -> LoadingScreen(stringResource(R.string.pairing_getting_code))
        is PairingUiState.Failed -> ErrorScreen(state.error, onRetry = onRetry)
        is PairingUiState.ShowingCode -> PairingCode(state)
        is PairingUiState.Paired -> Paired(state.userName)
    }
}

@Composable
private fun PairingCode(state: PairingUiState.ShowingCode) {
    ListScreen(title = stringResource(R.string.pairing_title)) {
        item {
            Text(
                text = groupPairingCode(state.code),
                style = MaterialTheme.typography.numeralMedium,
                color = Brand.Volt,
                textAlign = TextAlign.Center,
                // Read digit by digit by TalkBack rather than as "four hundred eighty-two".
                modifier = Modifier.semantics { contentDescription = state.code.toList().joinToString(" ") },
            )
        }
        item {
            Text(
                text = stringResource(R.string.pairing_instructions),
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        item {
            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                Text(
                    text = stringResource(
                        if (state.reconnecting) R.string.pairing_reconnecting else R.string.pairing_waiting,
                    ),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (state.reconnecting) Brand.Warning else Brand.MutedText,
                )
            }
        }
    }
}

@Composable
private fun Paired(userName: String?) {
    ListScreen {
        item {
            Icon(
                painter = painterResource(R.drawable.ic_check),
                contentDescription = null,
                tint = Brand.Success,
                modifier = Modifier.size(40.dp),
            )
        }
        item {
            Text(
                text = if (userName.isNullOrBlank()) {
                    stringResource(R.string.pairing_success)
                } else {
                    stringResource(R.string.pairing_success_named, userName)
                },
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}
