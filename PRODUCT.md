# Product

<!-- impeccable:product-schema 1 -->

Note: init could not interview the user (subagent run). Facts below come from docs/NOTES.md and docs/PLAN.md. Items marked (inferred) are unconfirmed.

## Platform

web

## Users

One person (n = 1). Uses it on a phone at the gym between sets, and on a laptop to review progress. Trains strength, bouldering, running and a cycling commute. Wears a Garmin watch. Most logging happens by talking to an agent; the app is for gym-floor entry and for looking at progress.

## Product Purpose

A personal source of truth for health data: activities, sets, food (Daily Dozen), sleep, recovery, supplements and notes. Everything is readable and writable through the same API that agents use. Success is about one hour a day of well-chosen training and a clear view of trends, with no guilt mechanics.

## Positioning

Agent-native and owned: the data lives in the user's own Postgres, every feature is a tool an agent can call, and the UI is a thin client over that API. Single-purpose fitness apps cannot offer a unified, queryable record.

## Operating Context

Phone in one hand at the gym, often bright light, sweaty or chalky fingers (inferred). Installed to the home screen as a PWA. Desktop is secondary and used for review. Single password login with a signed session cookie.

## Capabilities and Constraints

Screens: Today, Train, Log, Food, Insights, Settings. Next.js 16 App Router, Tailwind 4, TypeScript. No streaks, no badges, no consecutive-day counting. Guidance ("why this exercise") is shown where the user acts. Fast one-thumb set logging with last-time values prefilled.

## Brand Commitments

Name: trkr (lowercase). Palette basis is Pantone Cloud Dancer (11-4201, #F0EEE9) as the canvas. Visual direction is soft neobrutalism (set by the user after init; see docs/DESIGN.md).

## Evidence on Hand

No user research, testimonials or analytics. Do not fabricate any.

## Product Principles

1. The agent is the main interface; the UI never does anything an agent cannot.
2. Show goals, trends and weekly totals. Never punish a missed day.
3. Manual entry only for what a sensor cannot know.
4. Guidance lives at the point of action.
5. Fast and legible at the gym beats clever.

## Accessibility & Inclusion

WCAG AA contrast, large touch targets (48px minimum), colour never the only code for activity types (icon plus label always), respect reduced motion.
