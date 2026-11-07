import type { Tool } from "./registry";
import activities from "./activities";
import strength from "./strength";
import climbing from "./climbing";
import nutrition from "./nutrition";
import foods from "./foods";
import recovery from "./recovery";
import supplements from "./supplements";
import journal from "./journal";
import goals from "./goals";
import summary from "./summary";
import sql from "./sql";
import garmin from "./garmin";
import healthconnect from "./healthconnect";
import movement from "./movement";
import appSettings from "./app-settings";
import trackers from "./trackers";
import reminders from "./reminders";
import dayplan from "./dayplan";
import weather from "./weather";
import geo from "./geo";
import web from "./web";
import sync from "./sync";
import locations from "./locations";
import brief from "./brief";
import readiness from "./readiness";
import todoist from "./todoist";

// Every tool module default-exports an array of tools. Register new modules here.
export const tools: Tool[] = [
  ...activities,
  ...strength,
  ...climbing,
  ...nutrition,
  ...foods,
  ...recovery,
  ...supplements,
  ...journal,
  ...goals,
  ...summary,
  ...sql,
  ...garmin,
  ...healthconnect,
  ...movement,
  ...appSettings,
  ...trackers,
  ...reminders,
  ...dayplan,
  ...weather,
  ...geo,
  ...web,
  ...sync,
  ...locations,
  ...brief,
  ...readiness,
  ...todoist,
] as Tool[];

export const toolsByName = new Map(tools.map((t) => [t.name, t]));
