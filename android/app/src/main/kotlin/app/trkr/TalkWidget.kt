package app.trkr

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews

/**
 * Home-screen widget "Talk to trkr": a mic button (speech dialog, then one assistant turn in the
 * background) and a Type button (opens the app with the chat input focused).
 */
class TalkWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) update(context, manager, id)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: Bundle) {
        update(context, manager, id)
    }

    private fun update(context: Context, manager: AppWidgetManager, id: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_talk)
        views.setOnClickPendingIntent(R.id.widget_mic, micIntent(context))
        views.setOnClickPendingIntent(R.id.widget_type, typeIntent(context))
        views.setOnClickPendingIntent(R.id.widget_label, micIntent(context))
        // Narrow widgets drop the label so both buttons keep their size.
        val minWidth = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
        views.setViewVisibility(R.id.widget_label, if (minWidth < 190) View.GONE else View.VISIBLE)
        manager.updateAppWidget(id, views)
    }

    private fun micIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
            context, 1, Intent(context, VoiceActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    private fun typeIntent(context: Context): PendingIntent =
        PendingIntent.getActivity(
            context, 2, Notifier.composeIntent(context),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
}
