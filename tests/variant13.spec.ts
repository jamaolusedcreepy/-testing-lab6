import { test, expect, type Page, type TestInfo } from '@playwright/test';

const student = process.env.STUDENT_NAME ?? '';
const group = process.env.STUDENT_GROUP ?? '';

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('ФИО').fill(student);
  await page.getByLabel('Группа').fill(group);
  await page.getByRole('button', { name: 'Войти в магазин' }).click();
  const header = page.getByRole('banner');
  await expect(header.getByText(student, { exact: true })).toBeVisible();
  await expect(header.getByText(group, { exact: true })).toBeVisible();
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByLabel('ФИО')).toBeEditable();
  await expect(page.getByLabel('Группа')).toBeEditable();
  await expect(page.getByRole('button', { name: 'Войти в магазин' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Выйти' })).toHaveCount(0);
}

async function capture(page: Page, info: TestInfo, name: string) {
  await info.attach(name, { body: await page.screenshot(), contentType: 'image/png' });
}

test('T01 Вход показывает ФИО и группу, выход возвращает форму входа', async ({ page }, info) => {
  await test.step('Войти и проверить профиль', async () => {
    await login(page);
    await expect(page.getByRole('link', { name: 'Термокружка' }).first()).toBeVisible();
    await capture(page, info, '03a-profile');
  });
  await test.step('Выйти и проверить форму', async () => {
    await logout(page);
    await capture(page, info, '03b-login');
  });
});

// Проверки с изменением данных запускаются только с явным разрешением.
import type { APIRequestContext } from '@playwright/test';
const address = 'Москва, учебный адрес 5';
const name = 'Термокружка';
const url = '/api/v1';
let headers: Record<string,string>;
let id: string;
let products: {id:string, name:string, stock:number, price:number}[];
type Api = APIRequestContext;

async function api(r: Api, path: string, data?: object) {
  const res = await r.fetch(url + path, { headers, method: data ? 'POST' : 'GET', data });
  expect(res.ok(), path + ' HTTP ' + res.status()).toBeTruthy();
  const body = await res.text();
  return body ? JSON.parse(body) : undefined;
}

function totals(n: number) {
  const subtotal = n * 150000;
  const delivery = subtotal >= 300000 ? 0 : 30000;
  return {subtotal, discount:0, delivery, total:subtotal + delivery};
}
function item(n:number) {
  return {product_id:id, name, price:150000, quantity:n, line_total:n*150000};
}
function rub(k:number) {
  return (k/100).toLocaleString('ru-RU',{minimumFractionDigits:2}) + ' ₽';
}
async function amounts(p:Page,n:number) {
  const box=p.getByRole('complementary');
  await expect(box.getByRole('term')).toHaveText(['Товары','Скидка','Доставка','Итого']);
  const t=totals(n);
  await expect.soft(box.getByRole('definition')).toHaveText([rub(t.subtotal),'−'+rub(0),t.delivery ? rub(t.delivery) : 'Бесплатно',rub(t.total)]);
}
async function product(p:Page,stock:number,info?:TestInfo,tag='') {
  await p.getByRole('banner').getByText('Каталог',{exact:true}).click();
  const cards=p.locator('article[data-testid^="product-"]');
  await expect.poll(()=>cards.evaluateAll(nodes=>nodes.map(x=>x.getAttribute('data-testid')).sort()))
    .toEqual(products.map(x=>'product-'+x.id).sort());
  const card=p.getByTestId('product-'+id);
  await expect(card.getByText('В наличии: '+stock,{exact:true})).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  if(info) await capture(p,info,tag+'-catalog');
  await card.getByRole('link',{name,exact:true}).click();
  await expect(p).toHaveURL(new RegExp('/products/'+id+'$'));
  await expect(p.getByRole('heading',{name,exact:true})).toBeVisible();
  await expect(p.getByText('В наличии: '+stock,{exact:true})).toBeVisible();
  await expect(p.getByText(rub(150000),{exact:true})).toBeVisible();
  if(info) await info.attach(tag+'-product', {body: await p.getByRole('main').screenshot({animations:'disabled'}), contentType:'image/png'});
}
async function change(p:Page,button:string,method:string,path:string) {
  const pending=p.waitForResponse(r=>new URL(r.url()).pathname===url+path && r.request().method()===method);
  await p.getByRole('button',{name:button,exact:true}).click();
  return await pending;
}
async function add(p:Page,n:number) {
  await p.getByLabel('Количество').fill(String(n));
  const result=await change(p,'Добавить в корзину','POST','/cart/items');
  expect(result.ok()).toBeTruthy();
}
async function cart(p:Page,n:number,checkTotal=true) {
  await p.getByRole('banner').getByText(/Корзина/).click();
  const row=p.getByRole('article');
  await expect(row).toHaveCount(1);
  await expect(row.getByRole('link',{name})).toHaveAttribute('href','/products/'+id);
  await expect(row.getByRole('spinbutton')).toHaveValue(String(n));
  await expect(row).toContainText(rub(150000)+' / шт.');
  await expect(row.locator('strong')).toHaveText(rub(n*150000));
  if(checkTotal) await amounts(p,n);
}
async function order(p:Page,oid:string,n:number) {
  await expect(p).toHaveURL(new RegExp('/orders/'+oid+'$'));
  const main=p.getByRole('main');
  await expect(main.getByRole('heading',{name:'Заказ № '+oid.slice(0,8),exact:true})).toBeVisible();
  await expect(main.getByText(student,{exact:true})).toBeVisible();
  await expect(main.getByText(address,{exact:true})).toBeVisible();
  await expect(main.getByText(name,{exact:true})).toBeVisible();
  await expect.soft(main.locator('p').filter({hasText:'шт.'})).toHaveText([n+' шт. × '+rub(150000)]);
  await expect(main.getByText(name,{exact:true}).locator('../..')).toContainText(rub(150000*n));
  await amounts(p,n);
}
async function buy(p:Page,n:number) {
  await add(p,n);
  await cart(p,n);
  await p.getByLabel('Имя получателя').fill(student);
  await p.getByLabel('Адрес доставки').fill(address);
  const response=await change(p,'Оформить заказ','POST','/orders');
  expect(response.status()).toBe(201);
  const created=await response.json();
  expect(created.id).toBeTruthy();
  await expect(p).toHaveURL(new RegExp('/orders/'+created.id+'$'));
  return created.id as string;
}

test.describe('Термокружка',()=>{
  test.beforeEach(async({request})=>{
    if(process.env.LAB_RESET!=='yes') throw Error('Для сброса учебных данных укажите LAB_RESET=yes');
    headers={};
    const auth=await api(request,'/auth/login',{username:student,group});
    headers={Authorization:'Bearer '+auth.access_token};
    expect(await api(request,'/auth/me')).toMatchObject({username:student,group,workspace_id:auth.workspace_id});
    await api(request,'/workspace/reset',{confirm:true});
    expect((await api(request,'/cart')).items).toEqual([]);
    expect(await api(request,'/orders')).toEqual([]);
    products=await api(request,'/products');
    const mugs=products.filter(x=>x.name===name);
    expect(mugs).toHaveLength(1);
    expect(mugs[0]).toMatchObject({stock:3,price:150000});
    id=mugs[0].id;
  });

  test('T02 После покупки одной кружки остаток меняется с 3 до 2',async({page:p,request},info)=>{
    await login(p);
    await test.step('Сверить каталог и карточку до покупки',()=>product(p,3,info,'04-before'));
    await test.step('Купить одну кружку за 1 800 ₽ с доставкой',()=>buy(p,1));
    expect((await api(request,'/products/'+id)).stock).toBe(2);
    await test.step('Сверить каталог и карточку после покупки',()=>product(p,2,info,'04-after'));
  });

  test('T03 Корзина пересчитывает и сохраняет количество с трёх до двух',async({page:p,request},info)=>{
    await login(p);
    await product(p,3);
    await add(p,3);
    await cart(p,3);
    await capture(p,info,'05-three');
    await p.getByRole('spinbutton').fill('2');
    const changed=p.waitForResponse(r=>r.url().endsWith('/cart/items/'+id)&&r.request().method()!=='GET');
    await p.getByRole('button',{name:'Обновить'}).click();
    expect((await changed).ok()).toBeTruthy();
    await cart(p,2);
    await p.getByRole('banner').getByText('Каталог',{exact:true}).click();
    await expect(p.getByTestId('product-'+id)).toBeVisible();
    await cart(p,2);
    await capture(p,info,'05-two');
    expect(await api(request,'/cart')).toMatchObject({...totals(2),items:[item(2)]});
  });

  test('T04 Нельзя добавить ещё две кружки при двух в корзине и остатке три',async({page:p,request},info)=>{
    await api(request,'/cart/items',{product_id:id,quantity:2});
    const before=await api(request,'/cart');
    const orders=await api(request,'/orders');
    await login(p);
    await cart(p,2,false);
    await expect(p.getByRole("definition")).toHaveCount(4);
    const savedTotals=await p.getByRole("definition").allTextContents();
    await product(p,3);
    const field=p.getByLabel('Количество');
    await field.fill('2');
    const stock = products.find(x => x.id === id)!.stock;
    const inCart = before.items[0].quantity;
    const additional = Number(await field.inputValue());
    const requested = inCart + additional;

    console.log('Исходный остаток:', stock);
    console.log('В корзине:', inCart);
    console.log('Добавляем:', additional);
    console.log('Общее запрошенное количество:', requested);
    const button=p.getByRole('button',{name:'Добавить в корзину'});
    if(await button.isDisabled() || !(await field.evaluate((x:HTMLInputElement)=>x.validity.valid))){
      await info.attach('Ограничение формы',{body:'Форма блокирует добавление'});
      console.log('Добавление заблокировано формой браузера');
    } else {
      const response=await change(p,'Добавить в корзину','POST','/cart/items');
      console.log('Форма разрешила отправку запроса');
      console.log('Код ответа сервера:', response.status());
      expect.soft(response.status()).toBeGreaterThanOrEqual(400);
      expect.soft(response.status()).toBeLessThan(500);
      await expect.soft(p.getByText(/недостаточно|остаток|превыш|доступно|не хватает/i).first()).toBeVisible();
    }
    await capture(p,info,'06-result');
    const after = await api(request, '/cart');

    console.log('Количество после добавления:', after.items[0]?.quantity ?? 0);

    expect.soft(after).toEqual(before);
    expect.soft(await api(request,'/orders')).toEqual(orders);
    await cart(p,2,false);
    await expect(p.getByRole('definition')).toHaveText(savedTotals);
    await capture(p,info,'06-cart');
  });

  test('T05 Покупка трёх кружек без кода очищает корзину',async({page:p,request},info)=>{
    await login(p);
    await product(p,3);
    const oid=await buy(p,3);
    expect.soft(await api(request,'/orders/'+oid)).toMatchObject({id:oid,...totals(3),items:[item(3)],recipient:student,address});
    expect((await api(request,'/products/'+id)).stock).toBe(0);
    expect((await api(request,'/cart')).items).toEqual([]);
    await order(p,oid,3);
    await capture(p,info,'07-order');
    await p.getByRole('banner').getByText(/Корзина/).click();
    await expect(p.getByRole('main')).toContainText(/пуст/i);
    await capture(p,info,'07-empty');
  });

  test('T06 При нулевом остатке заказ доступен после повторного входа',async({page:p,request},info)=>{
    await api(request,'/cart/items',{product_id:id,quantity:3});
    const created=await api(request,'/orders',{recipient:student,address});
    if (!process.env.CI) await info.attach("Созданный заказ",{body:JSON.stringify(created),contentType:"application/json"});
    expect.soft(created).toMatchObject({items:[item(3)],...totals(3)});
    const original=await api(request,'/orders/'+created.id);
    if (!process.env.CI) await info.attach("Заказ до повторного входа",{body:JSON.stringify(original),contentType:"application/json"});
    expect.soft(original).toMatchObject({id:created.id,items:[item(3)],...totals(3),recipient:student,address});
    expect((await api(request,'/products/'+id)).stock).toBe(0);
    await login(p);
    const card=p.getByTestId('product-'+id);
    await expect.soft(card).toContainText(/нет в наличии|в наличии: 0|закончился/i);
    await card.scrollIntoViewIfNeeded();
    await capture(p,info,'08-stock');
    await logout(p);
    await login(p);
    await p.getByText('Мои заказы',{exact:true}).click();
    await p.locator('main a[href="/orders/'+created.id+'"]').click();
    await expect(p.getByText('Состав заказа',{exact:true})).toBeVisible();
    await capture(p,info,'08-history');
    expect(await api(request,'/orders/'+created.id)).toEqual(original);
    await order(p,created.id,3);
  });
});

