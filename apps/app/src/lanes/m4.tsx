/** The app screens of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { part } from '../part';
import { lazy } from 'react';
import type { LaneScreens } from './index';

const LessonPage = part(() => import('../screens/Learn').then((m) => m.LessonPage));
const CoursePage = part(() => import('../screens/Learn').then((m) => m.CoursePage));
const LessonEdit = part(() => import('../screens/LearnEdit').then((m) => m.LessonEdit));
const CourseEdit = part(() => import('../screens/LearnEdit').then((m) => m.CourseEdit));
const ExploreHome = part(() => import('../screens/Explore').then((m) => m.ExploreHome));
const ExperiencePage = part(() => import('../screens/Explore').then((m) => m.ExperiencePage));
const ExperienceEdit = part(() => import('../screens/ExploreEdit').then((m) => m.ExperienceEdit));
const InviteFriends = part(() => import('../screens/Invite').then((m) => m.InviteFriends));
const GroupYuhshi = part(() => import('../screens/GroupYuhshi').then((m) => m.GroupYuhshi));
const SpinWorld = part(() => import('../screens/WorldGames').then((m) => m.SpinWorld));
const WorldQuiz = part(() => import('../screens/WorldGames').then((m) => m.WorldQuiz));
const YuhshiDay = part(() => import('../screens/Day').then((m) => m.YuhshiDay));
const Duets = part(() => import('../screens/Duets').then((m) => m.Duets));

export const m4: LaneScreens = {
  'learn.lesson': { title: 'video.kind.lessons', show: (nav) => <LessonPage nav={nav} /> },
  'learn.lesson-edit': { title: 'learn.editTitle', show: (nav) => <LessonEdit nav={nav} /> },
  'learn.course': { title: 'learn.course', show: (nav) => <CoursePage nav={nav} /> },
  'learn.course-edit': { title: 'learn.courseEditTitle', show: (nav) => <CourseEdit nav={nav} /> },
  'profile.invite': { title: 'invite.title', show: (nav) => <InviteFriends nav={nav} /> },
  'world.group': { title: 'round.title', show: (nav) => <GroupYuhshi nav={nav} /> },
  'world.spin': { title: 'spin.title', show: (nav) => <SpinWorld nav={nav} /> },
  'world.quiz': { title: 'quiz.title', show: (nav) => <WorldQuiz nav={nav} /> },
  'day.home': { title: 'day.title', show: (nav) => <YuhshiDay nav={nav} /> },
  'discover.duets': { title: 'duet.title', show: (nav) => <Duets nav={nav} /> },
  'explore.home': { title: 'explore.title', show: (nav) => <ExploreHome nav={nav} /> },
  'explore.experience': { title: 'explore.page', show: (nav) => <ExperiencePage nav={nav} /> },
  'explore.edit': { title: 'explore.formEdit', show: (nav) => <ExperienceEdit nav={nav} /> },
};
