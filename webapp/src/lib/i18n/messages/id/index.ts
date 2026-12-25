// The Indonesian dictionary, one file per area, each typed against its English twin.
import { actions } from "./actions";
import { auth } from "./auth";
import { common } from "./common";
import { errors } from "./errors";
import { form } from "./form";
import { inputs } from "./inputs";
import { list } from "./list";
import { people } from "./people";
import { record } from "./record";
import { shared } from "./shared";
import { shell } from "./shell";
import { table } from "./table";
import { views } from "./views";

/** Every area on its own, so a test can check that no two areas define the same key. */
export const AREAS = {
  common,
  list,
  record,
  form,
  actions,
  shell,
  auth,
  table,
  inputs,
  errors,
  views,
  shared,
  people,
};

export const id = {
  ...common,
  ...list,
  ...record,
  ...form,
  ...actions,
  ...shell,
  ...auth,
  ...table,
  ...inputs,
  ...errors,
  ...views,
  ...shared,
  ...people,
};
