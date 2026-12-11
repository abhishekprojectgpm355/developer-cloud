import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { DatabaseStudioService } from './database-studio.service';

@Controller('workspaces/:workspaceId/databases/:databaseId/studio')
@UseGuards(AuthGuard)
export class DatabaseStudioController {
  constructor(private readonly studioService: DatabaseStudioService) {}

  @Get('schema')
  async getSchema(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.studioService.getSchema(req.authSession!.user.id, workspaceId, databaseId);
  }

  @Get('tables/:schema/:table/rows')
  async browseTableRows(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('schema') schema: string,
    @Param('table') table: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDir') sortDir?: 'asc' | 'desc',
    @Query('filterCol') filterCol?: string,
    @Query('filterOp') filterOp?: string,
    @Query('filterVal') filterVal?: string,
    @Query('search') search?: string,
  ) {
    return this.studioService.browseTableRows(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      schema,
      table,
      {
        page: page ? Number(page) : undefined,
        pageSize: pageSize ? Number(pageSize) : undefined,
        sortBy,
        sortDir,
        filterCol,
        filterOp,
        filterVal,
        search,
      },
    );
  }

  @Post('tables/:schema/:table/rows')
  async insertTableRow(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('schema') schema: string,
    @Param('table') table: string,
    @Body() body: { values?: Record<string, unknown> },
  ) {
    return this.studioService.insertTableRow(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      schema,
      table,
      body?.values ?? {},
    );
  }

  @Patch('tables/:schema/:table/rows')
  async updateTableRow(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('schema') schema: string,
    @Param('table') table: string,
    @Body() body: { key?: Record<string, unknown>; values?: Record<string, unknown> },
  ) {
    return this.studioService.updateTableRow(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      schema,
      table,
      body?.key ?? {},
      body?.values ?? {},
    );
  }

  @Delete('tables/:schema/:table/rows')
  async deleteTableRow(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('schema') schema: string,
    @Param('table') table: string,
    @Body() body: { key?: Record<string, unknown>; confirmDelete?: boolean },
  ) {
    return this.studioService.deleteTableRow(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      schema,
      table,
      body?.key ?? {},
      Boolean(body?.confirmDelete),
    );
  }

  @Post('tables')
  async createTable(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body()
    body: {
      schema?: string;
      tableName?: string;
      columns?: Array<{
        name?: string;
        type?: string;
        nullable?: boolean;
        primaryKey?: boolean;
        unique?: boolean;
        identity?: boolean;
        defaultKind?: string;
        defaultLiteral?: string;
      }>;
      previewOnly?: boolean;
      confirmSchemaChange?: boolean;
    },
  ) {
    return this.studioService.createTable(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Post('tables/:schema/:table/alter')
  @HttpCode(HttpStatus.OK)
  async alterTable(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('schema') schema: string,
    @Param('table') table: string,
    @Body()
    body: {
      action: 'ADD_COLUMN' | 'RENAME_COLUMN' | 'DROP_COLUMN' | 'DROP_TABLE';
      columnName?: string;
      newColumnName?: string;
      columnType?: string;
      nullable?: boolean;
      confirmSchemaChange?: boolean;
      confirmDestructive?: boolean;
      confirmTableName?: string;
    },
  ) {
    return this.studioService.alterTable(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      schema,
      table,
      body,
    );
  }

  @Post('sql/execute')
  @HttpCode(HttpStatus.OK)
  async executeSql(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body()
    body: {
      sql?: string;
      mode?: 'READ_ONLY' | 'WRITE';
      confirmWrite?: boolean;
      runId?: string;
      timeoutMs?: number;
    },
  ) {
    return this.studioService.executeSql(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Post('sql/:runId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelSql(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('runId') runId: string,
  ) {
    return this.studioService.cancelSql(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      runId,
    );
  }

  @Get('history')
  async listQueryHistory(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.studioService.listQueryHistory(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Get('saved-queries')
  async listSavedQueries(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.studioService.listSavedQueries(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Post('saved-queries')
  async createSavedQuery(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body()
    body: {
      name?: string;
      description?: string;
      sqlText?: string;
      mode?: 'READ_ONLY' | 'WRITE';
    },
  ) {
    return this.studioService.createSavedQuery(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Delete('saved-queries/:queryId')
  async deleteSavedQuery(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Param('queryId') queryId: string,
  ) {
    return this.studioService.deleteSavedQuery(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      queryId,
    );
  }

  @Post('csv/export')
  @HttpCode(HttpStatus.OK)
  async exportCsv(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body() body: { schema?: string; table?: string; sql?: string },
  ) {
    return this.studioService.exportCsv(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Post('csv/import')
  @HttpCode(HttpStatus.OK)
  async importCsv(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body()
    body: {
      schema: string;
      table: string;
      csvText: string;
      columnMapping?: Record<string, string>;
      previewOnly?: boolean;
    },
  ) {
    return this.studioService.importCsv(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Get('metrics')
  async getMetrics(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.studioService.getMetrics(req.authSession!.user.id, workspaceId, databaseId);
  }
}
