import {test,expect,type Page,type Browser} from '@playwright/test'
import {fresh,start,stop,db,origin,A,base} from './harness.ts'
import {ui} from '../packages/contracts/index.ts'
import {writeFileSync,mkdirSync} from 'node:fs'
import os from 'node:os'
test.beforeEach(async()=>{await fresh();await start()})
test.afterEach(stop)
test.afterAll(async()=>{await db.end()})
async function enter(browser:Browser,who:string){
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 p.setDefaultTimeout(7500)
 p.on('pageerror',e=>console.error(e.message,p.url()))
 await p.goto(origin)
 await p.locator('.choice').filter({hasText:who}).first().click()
 await p.locator('header').waitFor()
 return p
}
const button=(p:Page,title:string)=>p.getByRole('button',{name:title,exact:true}).first()
const click=(p:Page,title:string)=>button(p,title).click()
const nav=(p:Page,title:string)=>p.locator('.nav').getByRole('button',{name:title,exact:true}).click()
const shot=async(p:Page,name:string)=>{mkdirSync('evidence/route',{recursive:true});await p.screenshot({path:'evidence/route/'+name+'.png'})}
test('FD-T05,06,07,09,37 роли, клавиатура и маршруты',async({browser})=>{
 for(const profile of ui.profiles){
 const page=await enter(browser,profile.name)
 await expect(page).toHaveURL(origin+'/'+profile.start)
 const role=ui.roles.find(r=>r.id===profile.role)!
 await expect(page.locator('.navitem')).toHaveCount(role.sections.length)
 if(profile.id==='sasha'){
 await click(page,'Настроить интерфейс')
 await click(page,'Фокус')
 await click(page,'Тёмная')
 await click(page,'Быстро')
 await click(page,'Выкл.')
 await click(page,'Сохранить текущую')
 await page.getByLabel('Название').fill('Ночь')
 await click(page,'Сохранить')
 await expect(button(page,'Ночь')).toBeVisible()
 await page.keyboard.press('Escape')
 await expect(button(page,'Настроить интерфейс')).toBeFocused()
 await page.reload()
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
 await expect(page.locator('html')).toHaveAttribute('data-motion','off')
 await page.emulateMedia({reducedMotion:'reduce'})
 }
 if(profile.id==='lera'){
 await click(page,'Настроить интерфейс');await click(page,'Максимум')
 await click(page,'Готово');await expect(page.locator('html')).toHaveAttribute('data-theme','light')
 }
 const denied=ui.navigation.find(x=>!role.sections.includes(x.id))
 if(denied){await page.goto(origin+denied.route);await expect(page).toHaveURL(origin+'/home')}
 for(const route of role.sections){
 await page.goto(origin+'/'+route)
 await expect(page.locator('.crumb b')).toHaveText(ui.navigation.find(n=>n.id===route)!.label)
 await expect(page.locator('main')).not.toBeEmpty()
 }
 console.log(profile.id,role.sections.join(','))
 await page.close()
 }
})
test('FD-T11–13,23,39,41 три браузера и смена',async({browser})=>{
 const [m,s,l]=await Promise.all(['Марк','Саша','Лера'].map(x=>enter(browser,x)))
 for(const p of [s,l])await click(p,'Начать смену')
 await click(s,'Взять чат')
 await expect(s.locator('textarea[placeholder^="Написать"]')).toBeEnabled()
 await s.getByPlaceholder('Написать сообщение…').fill('Только Саша')
 await click(s,'Настроить метки')
 await s.getByLabel('Метки через запятую').fill('VIP, Команда')
 await click(s,'Сохранить')
 await click(s,'Передать чат')
 await s.getByLabel('Заметка для команды').fill('Уточнить время публикации')
 await s.locator('dialog').getByText('Передать',{exact:true}).click()
 await expect(l.getByText(/Для команды · Уточнить/)).toBeVisible()
 await expect(l.getByPlaceholder('Написать сообщение…')).toHaveValue('')
 await expect(s.getByPlaceholder('Написать сообщение…')).toHaveCount(0)
 await l.locator('.composer').getByRole('button',{name:'Шаблоны'}).click()
 await click(l,'Вставить')
 await click(l,'Отправить в демо')
 await expect(l.locator('.msg.out')).toHaveCount(1)
 await click(l,'Backstage')
 await l.getByLabel('Цена, $').fill('19.99')
 await click(l,'Проверить состав')
 await expect(button(l,'Подтвердить в демо')).toBeDisabled()
 await l.getByLabel('Цена, $').fill('20')
 await click(l,'Проверить состав')
 await expect(l.getByText(/Новых файлов · 10/)).toBeVisible()
 await click(l,'Подтвердить в демо')
 await click(l,'Напоминание')
 await l.locator('dialog input[name=title]').fill('Напомнить Алексу')
 await click(l,'Сохранить')
 await expect(l.locator('dialog')).toHaveCount(0)
 await shot(l,'transfer')
 await click(s,'Дана');await click(s,'Взять чат')
 await nav(m,'Аккаунты')
 await click(m,'Пауза сверки')
 await click(m,'Потерять подтверждение')
 await s.getByPlaceholder('Написать сообщение…').fill('Тест сверки')
 await click(s,'Отправить в демо')
 await expect(s.getByText(/Результат неизвестен/)).toBeVisible()
 await click(m,'Возобновить сверку')
 await expect(s.getByText('Тест сверки',{exact:true}).last()).toBeVisible()
 await expect(s.locator('.msg.out')).toHaveCount(1)
 const ms:number[]=[],sync:number[]=[]
 for(let j=0;j<105;j++){const t=performance.now(),r=await s.request.get(base+A+'/chats');expect(r.status()).toBe(200);if(j>=5)ms.push(performance.now()-t)}
 for(let j=0;j<30;j++){
 const t=performance.now(),r=await m.request.post(base+A+'/tasks',{headers:{Origin:origin,'Idempotency-Key':crypto.randomUUID()},data:{title:'Замер '+j,userId:'lera',done:false,dueAt:new Date().toISOString()}})
 expect(r.status()).toBe(200)
 if(!j){await nav(l,'Задачи')}
 await expect(l.getByText('Замер '+j,{exact:true})).toBeVisible()
 sync.push(performance.now()-t)
 }
 const p95=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.ceil(.95*x.length)-1]
 writeFileSync('evidence/perf.json',JSON.stringify({platform:os.platform(),cpu:os.cpus()[0].model,ram:os.totalmem(),browser:browser.version(),build:'production web',errors:0,ms,sync,readP95:p95(ms),syncP95:p95(sync)},null,2))
 expect(p95(ms)).toBeLessThan(400);expect(p95(sync)).toBeLessThan(2000)
 for(const p of [s,l]){await nav(p,'Смены');p.once('dialog',d=>d.accept());await click(p,'Завершить смену');await expect(button(p,'Начать смену')).toBeVisible()}
 for(const [p,who] of [[s,'Ира'],[l,'Mia Vale']] as const){await click(p,'Сменить роль');await p.locator('.profiles .choice').filter({hasText:who}).click()}
 await click(s,'Публикация');await s.getByLabel('Текст').fill('Вечер');await click(s,'Сохранить черновик')
 await s.locator('.postrow').first().click();await click(s,'На согласование')
 await nav(l,'Календарь');await click(l,'На согласовании');await l.locator('.postrow').first().click();await click(l,'Утвердить')
 await expect(l.locator('.postrow').first()).toContainText('В расписании')
 await shot(l,'approved')
 await nav(m,'Финансы')
 async function dates(){await m.getByLabel('Период').selectOption('0');await m.getByLabel('С',{exact:true}).fill('2026-12-17');await m.getByLabel('По',{exact:true}).fill('2026-12-18')}
 async function upload(file:string){await click(m,'Импорт');await m.locator('input[type=file]').setInputFiles('spec/Fandem-MVP/fixtures/'+file);await click(m,'Провести');await expect(m.locator('dialog')).toHaveCount(0)}
 await dates();await upload('01-sales-a.csv');await upload('01-sales-a.csv')
 for(const sale of ['s01','s02']){await click(m,sale);await m.locator('dialog select[name=user]').selectOption('sasha');await m.getByLabel('Причина').fill('Подтверждаю');await click(m,'Сохранить');await expect(m.locator('dialog')).toHaveCount(0)}
 await upload('02-refund-a.csv')
 await expect(m.locator('.value').last()).toHaveText('$20');await shot(m,'finance')
 await click(m,'Выбрать аккаунт');await click(m,'Lina Ray');await expect(m.locator('.account')).toContainText('Lina Ray');await expect(m).toHaveURL(origin+'/home');await nav(m,'Финансы');await expect(m.locator('h1')).toHaveText('Финансы');await dates();await upload('03-sales-b.csv')
 await expect(m.locator('.value').last()).toHaveText('$70')
 for(const p of [m,l,s])await p.close()
})
