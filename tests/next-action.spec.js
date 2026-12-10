import { test, expect } from '@playwright/test'
import { nextAction } from '../src/components/TodayDashboard/nextAction.js'

/* „Следва“ на „Днес“ е сметка, не мнение — значи се проверява като сметка.
   Всеки тест мести по един факт и гледа кое правило печели. */

const DAY = {
  hour: 14,
  checkinDue: false,
  weightCard: true, weighedToday: true,
  meals: 3, kcal: 2300, kcalTarget: 2400, protein: 170, proteinTarget: 180,
  hasPlan: true, trainedToday: true, trainedYesterday: false, trainingHabitOpen: false,
  lastWorkout: 'Upper A',
  habitsLeft: [],
}
const at = (over) => nextAction({ ...DAY, ...over })

test.describe('Какво следва днес', () => {
  test('затворен ден не иска нищо', () => {
    expect(at({})).toEqual({ id: 'done', go: null })
  })

  test('чекинът е пред всичко', () => {
    expect(at({ checkinDue: true, meals: 0, trainedToday: false }).id).toBe('checkin')
  })

  test('теглото се иска само сутрин и само ако картата му е на екрана', () => {
    expect(at({ hour: 8, weighedToday: false }).id).toBe('weigh')
    expect(at({ hour: 15, weighedToday: false }).id).toBe('done')
    expect(at({ hour: 8, weighedToday: false, weightCard: false }).id).toBe('done')
  })

  test('празен дневник: първото хранене, но не посред нощ', () => {
    expect(at({ meals: 0, kcal: 0 }).id).toBe('firstMeal')
    expect(at({ hour: 2, meals: 0, kcal: 0, weighedToday: true }).id).not.toBe('firstMeal')
    // Без зададена цел няма какво да се гони.
    expect(at({ meals: 0, kcal: 0, kcalTarget: 0 }).id).toBe('done')
  })

  test('тренировката се подсказва само когато човекът сам я е поискал', () => {
    // Тренирал вчера, навикът не стои отворен: почивен ден, не се пита.
    expect(at({ trainedToday: false, trainedYesterday: true }).id).toBe('done')
    // Два дни без тренировка.
    expect(at({ trainedToday: false, trainedYesterday: false })).toMatchObject({ id: 'train', last: 'Upper A' })
    // Навикът „Тренировка“ стои неотметнат.
    expect(at({ trainedToday: false, trainedYesterday: true, trainingHabitOpen: true }).id).toBe('train')
    // Без план няма към какво да води.
    expect(at({ trainedToday: false, hasPlan: false }).id).toBe('done')
  })

  test('храната: колко остава, и протеинът не пада под нула', () => {
    expect(at({ kcal: 1302, protein: 120.2 })).toEqual({ id: 'eat', go: 'nutrition', kcal: 1098, protein: 60 })
    expect(at({ kcal: 1302, protein: 200 }).protein).toBe(0)
    // Над 80 % денят минава за изпълнен — същият праг като наградата.
    expect(at({ kcal: 1920 }).id).toBe('done')
  })

  test('навиците идват последни и носят имената си', () => {
    expect(at({ habitsLeft: ['Сън 7ч', 'Без захар'] })).toEqual({ id: 'habits', go: '#habits', n: 2, names: ['Сън 7ч', 'Без захар'] })
  })
})
