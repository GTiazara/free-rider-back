import { BadRequestException, type ArgumentsHost } from '@nestjs/common';
import { SafeExceptionFilter } from './safe-exception.filter';

function createMockHost() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('SafeExceptionFilter', () => {
  const filter = new SafeExceptionFilter();

  it('préserve le statut et le message tableau d’une HttpException', () => {
    const { host, status, json } = createMockHost();
    filter.catch(new BadRequestException(['q trop court']), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      message: ['q trop court'],
    });
  });

  it('préserve le message texte d’une HttpException', () => {
    const { host, status, json } = createMockHost();
    filter.catch(new BadRequestException('Requête invalide'), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      message: 'Requête invalide',
    });
  });

  it('masque toute trace technique pour une erreur inattendue', () => {
    const { host, status, json } = createMockHost();
    const errorSpy = jest.spyOn(filter['logger'], 'error').mockImplementation(() => undefined);

    filter.catch(new Error('SECRET_DB_PASSWORD_LEAK'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Erreur interne du serveur.',
    });
    const body = json.mock.calls[0][0] as Record<string, unknown>;
    expect(body.stack).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('SECRET_DB_PASSWORD_LEAK');
    errorSpy.mockRestore();
  });
});
