const FIRST = ["Brave", "Lucky", "Swift", "Clever", "Jolly", "Bold", "Sunny", "Mighty", "Sly", "Merry", "Quick", "Wild"];
const SECOND = ["Mango", "Tiger", "Peacock", "Falcon", "Panda", "Mongoose", "Otter", "Cobra", "Parrot", "Yak", "Gecko", "Bison"];

const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

export const randomName = () => `${pick(FIRST)} ${pick(SECOND)}`;
