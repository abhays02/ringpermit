package com.ringpermit.demo

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.speech.RecognizerIntent
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlin.math.max

private val Paper = Color(0xFFF1F3EC)
private val Ink = Color(0xFF1A271F)
private val Forest = Color(0xFF185B46)
private val Soft = Color(0xFFDBE8DA)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(
                primary = Forest, onPrimary = Color.White, background = Paper,
                onBackground = Ink, surface = Color.White, onSurface = Ink,
                secondaryContainer = Soft, onSecondaryContainer = Ink,
                error = Color(0xFF9A322C)
            )) { HumanDemo() }
        }
    }
}

private const val DURATION = 180_000L
private const val ACTION = "Publish the tested build to staging only"
private const val EVIDENCE = "17 checks passed · build 2a0417 (fictional)"
private const val QUESTION = "May I publish this staging build now?"
private enum class Phase { RINGING, REVIEW, APPROVED, REJECTED, EXPIRED }

@Composable
private fun HumanDemo() {
    var started by rememberSaveable { mutableLongStateOf(SystemClock.elapsedRealtime()) }
    var phaseName by rememberSaveable { mutableStateOf(Phase.RINGING.name) }
    val phase = Phase.valueOf(phaseName)
    fun phaseTo(p: Phase) { phaseName = p.name }
    var seconds by remember { mutableLongStateOf(DURATION / 1000) }
    var confirmation by remember { mutableStateOf<Phase?>(null) }
    var draft by rememberSaveable { mutableStateOf("") }
    var reply by rememberSaveable { mutableStateOf("") }
    var voiceDisclosure by remember { mutableStateOf(false) }
    var voiceError by remember { mutableStateOf("") }

    fun stillPending(): Boolean {
        val now = SystemClock.elapsedRealtime()
        return now >= started && now - started < DURATION && Phase.valueOf(phaseName) == Phase.REVIEW
    }
    fun restart() {
        started = SystemClock.elapsedRealtime(); draft = ""; reply = ""; voiceError = ""
        confirmation = null; seconds = DURATION / 1000; phaseTo(Phase.RINGING)
    }

    LaunchedEffect(started, phaseName) {
        while (phase == Phase.RINGING || phase == Phase.REVIEW) {
            val now = SystemClock.elapsedRealtime()
            seconds = if (now < started) 0 else max(0L, (DURATION - (now - started) + 999) / 1000)
            if (seconds == 0L) {
                confirmation = null
                phaseTo(Phase.EXPIRED)
                break
            }
            delay(300)
        }
    }

    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK && stillPending()) {
            val spoken = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (!spoken.isNullOrBlank()) draft = spoken.take(1000)
        }
    }

    if (voiceDisclosure) {
        AlertDialog(
            onDismissRequest = { voiceDisclosure = false },
            title = { Text("Dictate a draft") },
            text = { Text("Android’s installed speech service may process audio online; offline preference is a hint, not a guarantee. Use text instead for sensitive information. Speech never approves an action.") },
            confirmButton = {
                TextButton(onClick = {
                    voiceDisclosure = false
                    if (!stillPending()) return@TextButton
                    try {
                        voice.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Draft your reply")
                        })
                    } catch (_: ActivityNotFoundException) { voiceError = "Speech service unavailable. You can type your reply." }
                    catch (_: SecurityException) { voiceError = "Speech service could not open. You can type your reply." }
                }) { Text("Open speech service") }
            },
            dismissButton = { TextButton(onClick = { voiceDisclosure = false }) { Text("Use text") } }
        )
    }

    confirmation?.let { chosen ->
        AlertDialog(
            onDismissRequest = { confirmation = null },
            title = { Text(if (chosen == Phase.APPROVED) "Confirm simulated approval" else "Confirm simulated rejection") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(ACTION, fontWeight = FontWeight.SemiBold)
                    Text(if (chosen == Phase.APPROVED) "This mock decision applies only to the fictional staging build shown above. Nothing will actually be deployed."
                    else "The mock agent will not proceed with this action.")
                }
            },
            confirmButton = {
                Button(onClick = {
                    confirmation = null
                    phaseTo(if (stillPending()) chosen else Phase.EXPIRED)
                }) { Text("Confirm") }
            },
            dismissButton = { TextButton(onClick = { confirmation = null }) { Text("Go back") } }
        )
    }

    Scaffold(containerColor = Paper) { pad ->
        Column(
            Modifier.fillMaxSize().padding(pad).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween) {
                Text("ringpermit.", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = Forest)
                Surface(shape = CircleShape, color = Soft) {
                    Text("OFFLINE DEMO", Modifier.padding(horizontal = 12.dp, vertical = 8.dp), fontSize = 11.sp, fontWeight = FontWeight.Medium)
                }
            }
            Text("Fictional task • no real calls or agent connected", style = MaterialTheme.typography.bodySmall, color = Ink.copy(alpha = 0.8f))
            when (phase) {
                Phase.RINGING, Phase.REVIEW -> {
                    Box(Modifier.align(Alignment.CenterHorizontally).size(88.dp).background(Soft, CircleShape)
                        .semantics { contentDescription = "Build agent avatar" }, contentAlignment = Alignment.Center) {
                        Text("B", style = MaterialTheme.typography.headlineLarge, color = Forest)
                    }
                    Text("Build agent", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold,
                        modifier = Modifier.align(Alignment.CenterHorizontally))
                    Text(if (phase==Phase.RINGING) "A decision is needed" else "Review the request", style = MaterialTheme.typography.bodyLarge,
                        modifier = Modifier.align(Alignment.CenterHorizontally))
                    Text("Expires in ${seconds / 60}m ${seconds % 60}s", modifier = Modifier.align(Alignment.CenterHorizontally), color = Forest)
                    ElevatedCard {
                        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text("REQUEST", style = MaterialTheme.typography.labelMedium, color = Forest)
                            Text(QUESTION, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Medium)
                            Text("Why it asks: staging releases require owner consent. It will not deploy until you decide.")
                            HorizontalDivider()
                            Label("Exact action", ACTION)
                            Label("Evidence", EVIDENCE)
                            Label("Scope", "Staging only. No production deploy and no sharing private data.")
                        }
                    }
                    if (phase == Phase.RINGING) {
                        Button(onClick = {
                            val now=SystemClock.elapsedRealtime()
                            phaseTo(if(now>=started && now-started<DURATION) Phase.REVIEW else Phase.EXPIRED)
                        }, modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)) { Text("Review request") }
                        OutlinedButton(onClick = { phaseTo(Phase.REJECTED) }, modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)) { Text("Decline demo request") }
                    } else {
                        Text("Send a reply (not authorization)", style = MaterialTheme.typography.titleMedium)
                        OutlinedTextField(value=draft,onValueChange={draft=it.take(1000)}, label={Text("Ask for clarification or add context")}, modifier=Modifier.fillMaxWidth(), maxLines=3)
                        Row(horizontalArrangement=Arrangement.spacedBy(8.dp), modifier=Modifier.fillMaxWidth()) {
                            OutlinedButton(onClick={voiceDisclosure=true},modifier=Modifier.weight(1f).heightIn(min=48.dp)) {Text("Dictate")}
                            Button(enabled=draft.isNotBlank(),onClick={if(stillPending()){reply=draft;draft=""}else phaseTo(Phase.EXPIRED)},modifier=Modifier.weight(1f).heightIn(min=48.dp)){Text("Save demo reply")}
                        }
                        if (voiceError.isNotEmpty()) Text(voiceError, color=MaterialTheme.colorScheme.error)
                        if (reply.isNotEmpty()) Text("Local reply: $reply",style=MaterialTheme.typography.bodyMedium)
                        OutlinedButton(onClick={confirmation=Phase.REJECTED},modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){ Text("Reject action") }
                        Button(onClick={confirmation=Phase.APPROVED},modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){Text("Review approval")}
                    }
                }
                else -> {
                    val approved=phase==Phase.APPROVED
                    Text(if (approved) "Approved in demo." else if (phase==Phase.EXPIRED) "Request expired." else "Action rejected.",style=MaterialTheme.typography.displaySmall,fontWeight=FontWeight.Bold)
                    Text(if (approved) "A mock agent would resume only with the exact authorized staging action."
                    else "A real agent would stop the proposed action. No approval was inferred.")
                    Text("This was entirely local and did not deploy or contact anything.", color=Forest)
                    Button(onClick={restart()},modifier=Modifier.fillMaxWidth().heightIn(min=56.dp)){Text("Try another demo")}
                }
            }
        }
    }
}

@Composable
private fun Label(label: String, body: String) {
    Column(verticalArrangement=Arrangement.spacedBy(3.dp)) {
        Text(label, style=MaterialTheme.typography.labelMedium, color=Forest)
        Text(body, style=MaterialTheme.typography.bodyMedium)
    }
}
