package app.trkr

import android.app.Activity
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

/** Shown by Health Connect ("how is this app using my data"). Required for the permission dialog to appear. */
class PermissionsRationaleActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val dp = resources.displayMetrics.density

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(getColor(R.color.canvas))
            val pad = (24 * dp).toInt()
            setPadding(pad, pad, pad, pad)
        }
        fun text(value: String, sizeSp: Float, bold: Boolean, color: Int, bottomDp: Int) = TextView(this).apply {
            text = value
            textSize = sizeSp
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setLineSpacing(0f, 1.15f)
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                .apply { bottomMargin = (bottomDp * dp).toInt() }
        }
        root.addView(text("Health data in trkr", 26f, true, getColor(R.color.ink), 16))
        root.addView(
            text(
                "trkr reads your workouts, sleep, steps, heart rate, weight and nutrition from Health Connect " +
                    "so your training log fills itself in.",
                16f, false, getColor(R.color.ink), 12,
            ),
        )
        root.addView(
            text(
                "The data goes only to your own trkr server and is never shared with anyone else. " +
                    "You can revoke access at any time in Health Connect settings.",
                16f, false, getColor(R.color.muted), 24,
            ),
        )
        root.addView(
            Button(this).apply {
                text = "Close"
                setOnClickListener { finish() }
            },
        )

        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val pad = (24 * dp).toInt()
            v.setPadding(pad, pad + bars.top, pad, pad + bars.bottom)
            insets
        }
        setContentView(root)
    }
}
