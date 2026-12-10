// Baixar meus dados (docs/arquitetura-api.md, seção 32, 32.20; decisão do dono
// de 10/12/2026, UP-64): o fã pede a cópia dos próprios dados no app, no
// formato do arquivo do painel, e guarda onde quiser pela folha de
// compartilhar. A tela mora nos Ajustes (`settings`).
export { myDataReader, startMyDataExport } from './api';
export {
  buildMyDataFile,
  collectMyData,
  myDataFileName,
  myDataFileText,
  type MyDataReader,
} from './collect';
export { MY_DATA_FORMAT } from './consts';
export { saveMyDataFile, shareMyDataFile } from './file';
export { downloadMyData, myDataMutationKeys, useDownloadMyDataMutation } from './queries';
export type {
  DownloadMyDataVariables,
  MyDataFile,
  MyDataPage,
  MyDataStart,
  MyDataStartRecord,
  SavedMyDataFile,
} from './types';
