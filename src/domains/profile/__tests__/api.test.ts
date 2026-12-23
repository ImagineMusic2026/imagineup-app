import { doc, getDoc, onSnapshot } from 'firebase/firestore';

import { storageFileExists, uploadLocalFile } from '@/firebase';

import { api } from '@/services/api';
import { fixtureContact, fixtureWallet } from '@/services/fixtures';

import {
  applyEditableProfile,
  fetchFanProfile,
  fetchMyAchievements,
  fetchMyInvite,
  fetchContact,
  fetchMyProfile,
  fetchMyProgress,
  fetchUsernameAvailability,
  updateContact,
  fetchWallet,
  photoUploaded,
  registerInviteLink,
  removeMyPhoto,
  reservePhotoUpload,
  setMyPhoto,
  toFanProfile,
  toFanPublicProfile,
  updateMyProfile,
  uploadFanPhoto,
  watchMyProfile,
} from '../api';

// O build do Firebase que o Jest resolve é ESM; o domínio só usa estas peças.
// O domínio não grava o perfil direto no Firestore desde a seção 28: sem updateDoc.
jest.mock('firebase/firestore', () => ({
  doc: jest.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: jest.fn(),
  onSnapshot: jest.fn(),
}));
jest.mock('@/firebase', () => ({
  getDb: () => ({}),
  storageFileExists: jest.fn(),
  uploadLocalFile: jest.fn(),
}));
jest.mock('@/services/api', () => ({
  api: { get: jest.fn(), put: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

// Lido na hora da chamada: cada teste escolhe a fonte.
let mockDataSource: 'api' | 'fixtures' = 'fixtures';
jest.mock('@/config/data-source', () => ({
  sourceOf: () => mockDataSource,
  usesFixtures: () => mockDataSource === 'fixtures',
}));

const getDocMock = jest.mocked(getDoc);
const onSnapshotMock = jest.mocked(onSnapshot);
const get = jest.mocked(api.get);

/** Um `Timestamp` do Firestore, só com o que o app usa. */
const timestamp = (iso: string) => ({ toDate: () => new Date(iso) });

/** Um snapshot do Firestore; `fromCache` quando o SDK respondeu com o cache dele, sem o servidor. */
function snapshot(data: Record<string, unknown> | null, fromCache = false) {
  return { exists: () => data !== null, data: () => data ?? undefined, metadata: { fromCache } };
}

const CAMILA = {
  displayName: 'Camila Ribeiro',
  username: 'camilarib',
  city: null,
  photoURL: null,
  createdAt: timestamp('2026-09-29T11:17:40.910Z'),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockDataSource = 'fixtures';
  fixtureWallet.reset();
});

/** Os campos do perfil novo (seção 28) com o padrão do ausente. */
const NO_DETAILS = { bio: null, gender: null, privateAccount: false, socials: null } as const;

describe('perfil do Firestore', () => {
  it('o Timestamp vira ISO, porque o cache vai para o disco em JSON', () => {
    expect(toFanProfile('uid-camila', CAMILA)).toEqual({
      uid: 'uid-camila',
      displayName: 'Camila Ribeiro',
      username: 'camilarib',
      city: null,
      photoURL: null,
      createdAt: '2026-09-29T11:17:40.910Z',
      usernameChangeableAt: null,
      usernameLockReason: null,
      ...NO_DETAILS,
    });
  });

  it('os campos do perfil novo (seção 28): bio, gênero, conta privada e as quatro redes', () => {
    expect(
      toFanProfile('uid-camila', {
        ...CAMILA,
        bio: 'Feira de Santana.\nFã do Netto desde o primeiro show.',
        gender: 'woman',
        privateAccount: true,
        socials: {
          instagram: 'camila.teste.up',
          tiktok: 'camila.teste.up',
          linkedin: 'camila-teste-imagineup',
          x: 'camilatesteup',
        },
      }),
    ).toMatchObject({
      bio: 'Feira de Santana.\nFã do Netto desde o primeiro show.',
      gender: 'woman',
      privateAccount: true,
      socials: {
        instagram: 'camila.teste.up',
        tiktok: 'camila.teste.up',
        x: 'camilatesteup',
      },
    });
  });

  it('sem os campos novos (o perfil de antes), o ausente vale o padrão', () => {
    expect(toFanProfile('uid-camila', CAMILA)).toMatchObject(NO_DETAILS);
  });

  it('os campos novos fora do formato: a rede torta e o gênero desconhecido viram null', () => {
    expect(
      toFanProfile('uid-camila', {
        ...CAMILA,
        bio: 42,
        gender: 'other',
        privateAccount: 'true',
        socials: {
          instagram: 'https://golpe.example/camila',
          tiktok: 'Camila',
          // O LinkedIn (que saiu em 02/11/2026) não conta.
          linkedin: 'thalita-teste-imagineup',
          x: 7,
          facebook: 'camila',
        },
      }),
    ).toMatchObject({
      bio: null,
      gender: null,
      privateAccount: false,
      socials: null,
    });
    expect(
      toFanProfile('uid-camila', { ...CAMILA, socials: { instagram: 'Camila' } }).socials,
    ).toBeNull();
    expect(toFanProfile('uid-camila', { ...CAMILA, socials: 'camila' }).socials).toBeNull();
  });

  it('a resposta do PUT /me/profile entra no perfil em cache, com a mesma conferência das redes', () => {
    const cached = toFanProfile('uid-camila', {
      ...CAMILA,
      photoURL: 'https://fotos/camila.jpg',
      suspendedAt: null,
    });
    expect(
      applyEditableProfile(cached, {
        displayName: 'Camila R.',
        username: 'camilaribeiro',
        usernameChangeableAt: '2026-11-06T15:00:00.000Z',
        bio: 'Oi',
        city: 'Irará, BA',
        gender: 'woman',
        privateAccount: true,
        socials: { instagram: 'camila.teste.up', tiktok: 'Torto', x: null },
      }),
    ).toEqual({
      ...cached,
      displayName: 'Camila R.',
      username: 'camilaribeiro',
      usernameChangeableAt: '2026-11-06T15:00:00.000Z',
      bio: 'Oi',
      city: 'Irará, BA',
      gender: 'woman',
      privateAccount: true,
      socials: { instagram: 'camila.teste.up', tiktok: null, x: null },
    });
  });

  it('o prazo do @ (bloco 9) vira ISO; sem ele, null', () => {
    expect(
      toFanProfile('uid-camila', {
        ...CAMILA,
        usernameChangeableAt: timestamp('2026-11-06T15:00:00.000Z'),
      }).usernameChangeableAt,
    ).toBe('2026-11-06T15:00:00.000Z');
    expect(toFanProfile('uid-camila', CAMILA).usernameChangeableAt).toBeNull();
  });

  it('quem pôs o prazo do @ (seção 32): só moderation; o ausente, null e o valor estranho viram null', () => {
    const lockReason = (value: unknown) =>
      toFanProfile('uid-camila', {
        ...CAMILA,
        usernameChangeableAt: timestamp('2026-11-06T15:00:00.000Z'),
        usernameLockReason: value,
      }).usernameLockReason;
    expect(lockReason('moderation')).toBe('moderation');
    expect(lockReason(null)).toBeNull();
    expect(lockReason(undefined)).toBeNull();
    expect(lockReason('central')).toBeNull();
    expect(lockReason(1)).toBeNull();
    // O perfil de antes da seção 32, sem o campo.
    expect(toFanProfile('uid-camila', CAMILA).usernameLockReason).toBeNull();
  });

  it('a resposta do PUT /me/profile leva o motivo do prazo ao cache; a de antes, sem o campo, vale null', () => {
    const cached = toFanProfile('uid-camila', {
      ...CAMILA,
      usernameChangeableAt: timestamp('2026-11-06T15:00:00.000Z'),
      usernameLockReason: 'moderation',
    });
    expect(cached.usernameLockReason).toBe('moderation');
    const edited = {
      displayName: 'Camila Ribeiro',
      username: 'fa123456',
      usernameChangeableAt: '2026-11-06T15:00:00.000Z',
      bio: 'Oi',
      city: null,
      gender: null,
      privateAccount: false,
      socials: { instagram: null, tiktok: null, x: null },
    };
    const reasonAfter = (usernameLockReason: unknown) =>
      applyEditableProfile(cached, {
        ...edited,
        usernameLockReason: usernameLockReason as 'moderation' | null,
      }).usernameLockReason;
    expect(reasonAfter('moderation')).toBe('moderation');
    expect(reasonAfter(null)).toBeNull();
    expect(reasonAfter('central')).toBeNull();
    // A api de antes da seção 32 não manda o campo: o prazo dela é o do fã.
    expect(applyEditableProfile(cached, edited).usernameLockReason).toBeNull();
  });

  it('a suspensão (bloco 11) vira ISO e só aparece quando existe', () => {
    expect(
      toFanProfile('uid-camila', {
        ...CAMILA,
        suspendedAt: timestamp('2026-10-07T12:00:00.000Z'),
      }).suspendedAt,
    ).toBe('2026-10-07T12:00:00.000Z');
    expect(toFanProfile('uid-camila', CAMILA)).not.toHaveProperty('suspendedAt');
    expect(toFanProfile('uid-camila', { ...CAMILA, suspendedAt: null })).not.toHaveProperty(
      'suspendedAt',
    );
  });

  it('o motivo da suspensão (seção 29) só com os quatro valores, e só com a suspensão', () => {
    const suspended = (reason: unknown) =>
      toFanProfile('uid-camila', {
        ...CAMILA,
        suspendedAt: timestamp('2026-10-07T12:00:00.000Z'),
        suspensionReason: reason,
      }).suspensionReason;
    expect(suspended('spam')).toBe('spam');
    expect(suspended('offensive')).toBe('offensive');
    expect(suspended('harassment')).toBe('harassment');
    expect(suspended('other')).toBe('other');
    expect(suspended('fraude')).toBeNull();
    expect(suspended(3)).toBeNull();
    expect(suspended(undefined)).toBeNull();
    // Sem a suspensão, o perfil de sempre fica igual, sem o campo.
    expect(toFanProfile('uid-camila', { ...CAMILA, suspensionReason: 'spam' })).not.toHaveProperty(
      'suspensionReason',
    );
  });

  it('campo fora do formato vira null em vez de quebrar a tela', () => {
    expect(
      toFanProfile('uid', { displayName: 42, username: '', city: ['x'], createdAt: 'não é data' }),
    ).toEqual({
      uid: 'uid',
      displayName: null,
      username: null,
      city: null,
      photoURL: null,
      createdAt: null,
      usernameChangeableAt: null,
      usernameLockReason: null,
      ...NO_DETAILS,
    });
  });

  it('lê users/{uid} do próprio fã', async () => {
    getDocMock.mockResolvedValue(snapshot(CAMILA) as never);
    await expect(fetchMyProfile('uid-camila')).resolves.toMatchObject({
      uid: 'uid-camila',
      username: 'camilarib',
    });
    expect(doc).toHaveBeenCalledWith({}, 'users', 'uid-camila');
  });

  it('perfil ainda não criado pela função de cadastro volta null', async () => {
    getDocMock.mockResolvedValue(snapshot(null) as never);
    await expect(fetchMyProfile('uid-novo')).resolves.toBeNull();
  });

  it('a escuta avisa cada mudança, com null enquanto o perfil não existe', () => {
    const unsubscribe = jest.fn();
    onSnapshotMock.mockReturnValue(unsubscribe);
    const onChange = jest.fn();

    const stop = watchMyProfile('uid-camila', onChange);
    const [, next] = onSnapshotMock.mock.calls[0] as unknown as [
      unknown,
      (value: ReturnType<typeof snapshot>) => void,
    ];
    next(snapshot(null));
    next(snapshot({ ...CAMILA, photoURL: 'https://fotos/camila.jpg' }));

    expect(onChange).toHaveBeenNthCalledWith(1, null);
    expect(onChange).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ photoURL: 'https://fotos/camila.jpg' }),
    );
    stop();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('sem rede, o "não existe" do cache do SDK não apaga o perfil; o do servidor, sim', () => {
    onSnapshotMock.mockReturnValue(jest.fn());
    const onChange = jest.fn();

    watchMyProfile('uid-camila', onChange);
    const [, next] = onSnapshotMock.mock.calls[0] as unknown as [
      unknown,
      (value: ReturnType<typeof snapshot>) => void,
    ];
    // Abertura a frio sem rede: o cache do SDK (só em memória) está vazio.
    next(snapshot(null, true));
    expect(onChange).not.toHaveBeenCalled();

    next(snapshot(CAMILA, true));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ username: 'camilarib' }));
    next(snapshot(null, false));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe('carteira', () => {
  it('sem a API, lê a carteira das fixtures, a mesma que o resgate desconta', async () => {
    await expect(fetchWallet()).resolves.toEqual({
      balance: 12_480,
      xp: 12_480,
      seasonPoints: 4_120,
    });
    fixtureWallet.spend(8_500);
    await expect(fetchWallet()).resolves.toMatchObject({ balance: 3_980, xp: 12_480 });
    expect(get).not.toHaveBeenCalled();
  });

  it('com a API, pede /me/wallet', async () => {
    mockDataSource = 'api';
    get.mockResolvedValue({ data: { balance: 1, xp: 2, seasonPoints: 3 } });
    await expect(fetchWallet()).resolves.toEqual({ balance: 1, xp: 2, seasonPoints: 3 });
    expect(get).toHaveBeenCalledWith('/me/wallet');
  });
});

describe('nível e conquistas', () => {
  it('sem a API, o nível sai do XP da carteira das fixtures', async () => {
    await expect(fetchMyProgress()).resolves.toMatchObject({
      xp: 12_480,
      level: { number: 7, name: 'Purainha' },
      weekEarned: 840,
    });
    await expect(fetchMyAchievements()).resolves.toMatchObject({
      unlockedCount: 14,
      totalCount: 32,
    });
    expect(get).not.toHaveBeenCalled();
  });

  it('com a API, pede /me/progress e /me/achievements', async () => {
    mockDataSource = 'api';
    get
      .mockResolvedValueOnce({ data: { xp: 1 } })
      .mockResolvedValueOnce({ data: { totalCount: 2 } });
    await expect(fetchMyProgress()).resolves.toEqual({ xp: 1 });
    await expect(fetchMyAchievements()).resolves.toEqual({ totalCount: 2 });
    expect(get.mock.calls.map(([url]) => url)).toEqual(['/me/progress', '/me/achievements']);
  });
});

describe('convite do fã', () => {
  it('sem a API, o código de exemplo e as regras de pontos do convite', async () => {
    await expect(fetchMyInvite()).resolves.toEqual({
      code: 'CAMILA12',
      pointsPerVisit: 2,
      pointsPerSignup: 10,
    });
  });

  it('com a API, pede /me/invite, com o link e a base do servidor', async () => {
    mockDataSource = 'api';
    const invite = {
      code: 'K7P3M9QX',
      url: 'https://imagineup-painel.vercel.app/?ref=K7P3M9QX',
      linkBase: 'https://imagineup-painel.vercel.app',
      pointsPerVisit: 1,
      pointsPerSignup: 5,
    };
    get.mockResolvedValue({ data: invite });
    await expect(fetchMyInvite()).resolves.toEqual(invite);
    expect(get).toHaveBeenCalledWith('/me/invite');
  });

  it('o link compartilhado: com a API, o PUT com o id codificado e a chave', async () => {
    mockDataSource = 'api';
    const put = jest.mocked(api.put);
    put.mockResolvedValue({ data: { linkId: 'post:p-clipe', created: true } });
    await expect(registerInviteLink('post:p-clipe', 'chave-link-0001')).resolves.toEqual({
      linkId: 'post:p-clipe',
      created: true,
    });
    expect(put).toHaveBeenCalledWith('/me/invite/links/post%3Ap-clipe', undefined, {
      headers: { 'Idempotency-Key': 'chave-link-0001' },
    });
  });

  it('o link compartilhado nas fixtures: nada vai à API, e os links de exemplo não mudam', async () => {
    await expect(registerInviteLink('invite', 'chave-link-0002')).resolves.toEqual({
      linkId: 'invite',
      created: false,
    });
    expect(api.put).not.toHaveBeenCalled();
  });
});

describe('perfil editável (bloco 9 e seção 28)', () => {
  it('salvar o perfil vai ao PUT /me/profile com só o que mudou, a chave e o prazo da tentativa', async () => {
    mockDataSource = 'api';
    const put = jest.mocked(api.put);
    const edited = {
      displayName: 'Camila Ribeiro',
      username: 'camilarib',
      usernameChangeableAt: null,
      bio: 'Oi',
      city: null,
      gender: null,
      privateAccount: false,
      socials: { instagram: 'camila.teste.up', tiktok: null, x: null },
    };
    put.mockResolvedValueOnce({ data: edited });
    const controller = new AbortController();
    await expect(
      updateMyProfile(
        { bio: 'Oi', city: null, socials: { instagram: 'camila.teste.up' } },
        'profile-chave-0001',
        controller.signal,
      ),
    ).resolves.toEqual(edited);
    expect(put).toHaveBeenCalledWith(
      '/me/profile',
      { bio: 'Oi', city: null, socials: { instagram: 'camila.teste.up' } },
      { headers: { 'Idempotency-Key': 'profile-chave-0001' }, signal: controller.signal },
    );
  });

  it('a disponibilidade do @ vai com o parâmetro', async () => {
    mockDataSource = 'api';
    get.mockResolvedValue({ data: { username: 'camilaribeiro', status: 'available' } });
    await expect(fetchUsernameAvailability('camilaribeiro')).resolves.toEqual({
      username: 'camilaribeiro',
      status: 'available',
    });
    expect(get).toHaveBeenCalledWith('/me/username/availability', {
      params: { username: 'camilaribeiro' },
    });
  });

  it('o WhatsApp guardado (seção 35) vem de GET /me/contact, conferido de novo', async () => {
    mockDataSource = 'api';
    get.mockResolvedValueOnce({ data: { whatsapp: '+5575991234567' } });
    await expect(fetchContact()).resolves.toEqual({ whatsapp: '+5575991234567' });
    expect(get).toHaveBeenCalledWith('/me/contact');
    for (const data of [{ whatsapp: null }, { whatsapp: '(75) 99123-4567' }, {}, null]) {
      get.mockResolvedValueOnce({ data });
      await expect(fetchContact()).resolves.toEqual({ whatsapp: null });
    }
  });

  it('trocar e apagar o WhatsApp é PUT /me/contact com a chave, e a resposta é conferida de novo', async () => {
    mockDataSource = 'api';
    const put = jest.mocked(api.put);
    put.mockResolvedValueOnce({ data: { whatsapp: '+5575991234567' } });
    await expect(updateContact('(75) 99123-4567', 'contact-chave-0001')).resolves.toEqual({
      whatsapp: '+5575991234567',
    });
    expect(put).toHaveBeenCalledWith(
      '/me/contact',
      { whatsapp: '(75) 99123-4567' },
      { headers: { 'Idempotency-Key': 'contact-chave-0001' } },
    );
    put.mockResolvedValueOnce({ data: { whatsapp: 'estranho' } });
    await expect(updateContact(null, 'contact-chave-0002')).resolves.toEqual({ whatsapp: null });
  });

  it('nas fixtures, trocar e apagar gravam no contato de exemplo; fora do formato, 400 com o campo', async () => {
    fixtureContact.reset();
    await expect(updateContact('(11) 98765-4321', 'contact-chave-0001')).resolves.toEqual({
      whatsapp: '+5511987654321',
    });
    expect(fixtureContact.get()).toBe('+5511987654321');
    await expect(updateContact('(75) 3221-4567', 'contact-chave-0002')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_request',
      details: { field: 'whatsapp' },
    });
    expect(fixtureContact.get()).toBe('+5511987654321');
    await expect(updateContact(null, 'contact-chave-0003')).resolves.toEqual({ whatsapp: null });
    expect(fixtureContact.get()).toBeNull();
    expect(jest.mocked(api.put)).not.toHaveBeenCalled();
  });

  it('nas fixtures, o WhatsApp é o do último resgate de exemplo, sem rede', async () => {
    fixtureContact.reset();
    await expect(fetchContact()).resolves.toEqual({ whatsapp: null });
    fixtureContact.set('+5511987654321');
    await expect(fetchContact()).resolves.toEqual({ whatsapp: '+5511987654321' });
    fixtureContact.reset();
    expect(get).not.toHaveBeenCalled();
  });

  it('gravar e tirar a foto vão com a chave da tentativa', async () => {
    mockDataSource = 'api';
    const put = jest.mocked(api.put);
    const remove = jest.mocked(api.delete);
    put.mockResolvedValueOnce({ data: { photoURL: 'https://fotos/nova.jpg' } });
    await expect(
      setMyPhoto('fans/uid-camila/photo-abcdefgh.jpg', 'photo-abcdefgh'),
    ).resolves.toEqual({ photoURL: 'https://fotos/nova.jpg' });
    expect(put).toHaveBeenLastCalledWith(
      '/me/photo',
      { path: 'fans/uid-camila/photo-abcdefgh.jpg' },
      { headers: { 'Idempotency-Key': 'photo-abcdefgh' } },
    );
    remove.mockResolvedValueOnce({ data: { photoURL: null } });
    await expect(removeMyPhoto('photo-remove-0001')).resolves.toEqual({ photoURL: null });
    expect(remove).toHaveBeenCalledWith('/me/photo', {
      headers: { 'Idempotency-Key': 'photo-remove-0001' },
    });
  });

  it('a vaga do envio vai ao POST /me/photo/upload com o caminho e a chave', async () => {
    mockDataSource = 'api';
    const post = jest.mocked(api.post);
    const slot = {
      path: 'fans/uid-camila/photo-abcdefgh.jpg',
      expiresAt: '2026-10-08T15:10:00.000Z',
    };
    post.mockResolvedValueOnce({ data: slot });
    await expect(
      reservePhotoUpload('fans/uid-camila/photo-abcdefgh.jpg', 'photo-upload-0001'),
    ).resolves.toEqual(slot);
    expect(post).toHaveBeenCalledWith(
      '/me/photo/upload',
      { path: 'fans/uid-camila/photo-abcdefgh.jpg' },
      { headers: { 'Idempotency-Key': 'photo-upload-0001' } },
    );
  });

  it('o envio da foto vai para a pasta do fã, com o id da tentativa e o tipo JPEG', async () => {
    mockDataSource = 'api';
    jest.mocked(uploadLocalFile).mockResolvedValue(undefined);
    await expect(uploadFanPhoto('uid-camila', 'file:///pronta.jpg', 'abcdefgh')).resolves.toBe(
      'fans/uid-camila/photo-abcdefgh.jpg',
    );
    expect(uploadLocalFile).toHaveBeenCalledWith(
      'fans/uid-camila/photo-abcdefgh.jpg',
      'file:///pronta.jpg',
      'image/jpeg',
    );
    jest.mocked(storageFileExists).mockResolvedValue(true);
    await expect(photoUploaded('fans/uid-camila/photo-abcdefgh.jpg')).resolves.toBe(true);
  });

  it('nas fixtures, o perfil, o @ e a foto não imitam: lançam sem chamar nada', async () => {
    await expect(updateMyProfile({ bio: 'Oi' }, 'profile-chave-0001')).rejects.toThrow();
    await expect(fetchUsernameAvailability('camilaribeiro')).rejects.toThrow();
    await expect(setMyPhoto('fans/u/photo-abcdefgh.jpg', 'chave-0001')).rejects.toThrow();
    await expect(uploadFanPhoto('u', 'file:///x.jpg', 'abcdefgh')).rejects.toThrow();
    await expect(reservePhotoUpload('fans/u/photo-abcdefgh.jpg', 'chave-0001')).rejects.toThrow();
    expect(api.post).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.put).not.toHaveBeenCalled();
    expect(uploadLocalFile).not.toHaveBeenCalled();
  });
});

describe('perfil público de outro fã (seção 28)', () => {
  const THALITA = {
    uid: 'fa-rank-01',
    displayName: 'Thalita Santos',
    username: 'thalitasan',
    photoURL: null,
    restricted: false,
    bio: 'Do arrocha ao piseiro, sigo o Netto em todo São João.\nIrará na veia.',
    socials: {
      instagram: 'thalita.teste.up',
      tiktok: 'thalita.teste.up',
      x: 'thalitatesteup',
    },
    streak: 12,
    blockedByMe: false,
  };

  it('com a API, pede /fans/:fanId com o id codificado e confere a resposta', async () => {
    mockDataSource = 'api';
    get.mockResolvedValue({ data: THALITA });
    await expect(fetchFanProfile('fa-rank-01')).resolves.toEqual(THALITA);
    expect(get).toHaveBeenCalledWith('/fans/fa-rank-01');

    get.mockResolvedValue({ data: { ...THALITA, uid: 'a/b' } });
    await fetchFanProfile('a/b');
    expect(get).toHaveBeenLastCalledWith('/fans/a%2Fb');
  });

  it('a rede torta da resposta é descartada, e a chave estranha, o gênero e a cidade não passam', async () => {
    mockDataSource = 'api';
    get.mockResolvedValue({
      data: {
        ...THALITA,
        gender: 'woman',
        city: 'Irará, BA',
        socials: {
          instagram: 'https://evil.example/x',
          tiktok: 'thalita.teste.up',
          x: 'muito_comprido_para_o_x',
          site: 'evil.example',
        },
      },
    });
    const profile = await fetchFanProfile('fa-rank-01');
    expect(profile.socials).toEqual({
      instagram: null,
      tiktok: 'thalita.teste.up',
      x: null,
    });
    expect(Object.keys(profile)).toEqual([
      'uid',
      'displayName',
      'username',
      'photoURL',
      'restricted',
      'bio',
      'socials',
      'streak',
      'blockedByMe',
    ]);

    // Nenhuma rede no padrão (o LinkedIn saiu em 02/11/2026 e não conta): sem redes.
    get.mockResolvedValue({
      data: { ...THALITA, socials: { linkedin: 'thalita-teste-imagineup', x: 'Thalita Teste' } },
    });
    await expect(fetchFanProfile('fa-rank-01')).resolves.toMatchObject({ socials: null });
  });

  it('fechado, nunca a bio nem as redes, mesmo que a resposta traga; campo fora do formato vira null', () => {
    expect(
      toFanPublicProfile('fa-rank-05', { ...THALITA, uid: 'fa-rank-05', restricted: true }),
    ).toEqual({
      ...THALITA,
      uid: 'fa-rank-05',
      restricted: true,
      bio: null,
      socials: null,
      streak: null,
    });
    expect(
      toFanPublicProfile('fa-x', { displayName: 42, username: '', restricted: 'sim' }),
    ).toEqual({
      uid: 'fa-x',
      displayName: null,
      username: null,
      photoURL: null,
      restricted: false,
      bio: null,
      socials: null,
      streak: null,
      blockedByMe: false,
    });
  });

  it('a sequência do check-in (seção 52): só na completa; a api de antes e o valor torto dão null', () => {
    const streakOf = (data: object) => toFanPublicProfile('fa-rank-01', data).streak;
    expect(streakOf({ ...THALITA, streak: 12 })).toBe(12);
    expect(streakOf({ ...THALITA, streak: 0 })).toBe(0);
    expect(streakOf({ ...THALITA, streak: 12, restricted: true })).toBeNull();
    const { streak: _streak, ...before } = THALITA;
    for (const data of [before, ...[null, '12', -1, 1.5].map((streak) => ({ ...THALITA, streak }))])
      expect(streakOf(data)).toBeNull();
  });

  it('o blockedByMe (seção 29) nas duas visões; só o true vale, e a api de antes, sem o campo, dá false', () => {
    expect(toFanPublicProfile('fa-rank-01', { ...THALITA, blockedByMe: true })).toEqual({
      ...THALITA,
      blockedByMe: true,
    });
    expect(
      toFanPublicProfile('fa-rank-05', { ...THALITA, restricted: true, blockedByMe: true }),
    ).toMatchObject({ restricted: true, bio: null, socials: null, blockedByMe: true });
    const { blockedByMe: _blocked, ...before } = THALITA;
    expect(toFanPublicProfile('fa-rank-01', before).blockedByMe).toBe(false);
    expect(toFanPublicProfile('fa-rank-01', { ...THALITA, blockedByMe: 'sim' }).blockedByMe).toBe(
      false,
    );
  });

  it('com a API, o 404 passa como veio', async () => {
    mockDataSource = 'api';
    const notFound = new Error('fan_not_found');
    get.mockRejectedValue(notFound);
    await expect(fetchFanProfile('fa-ninguem')).rejects.toBe(notFound);
  });

  it('nas fixtures, o perfil de exemplo sem chamar a API; o desconhecido dá 404 fan_not_found', async () => {
    await expect(fetchFanProfile('fa-rank-01')).resolves.toEqual(THALITA);
    // A fa-rank-13 começa bloqueada, como no seed (29.10).
    await expect(fetchFanProfile('fa-rank-13')).resolves.toMatchObject({ blockedByMe: true });
    await expect(fetchFanProfile('fa-rank-05')).resolves.toMatchObject({
      restricted: true,
      bio: null,
      socials: null,
    });
    await expect(fetchFanProfile('me')).rejects.toMatchObject({
      status: 404,
      code: 'fan_not_found',
    });
    expect(get).not.toHaveBeenCalled();
  });
});
