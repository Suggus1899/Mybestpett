import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types.js';
import { CurrentUser, Public, Roles } from '../auth/decorators.js';
import {
  createApplicationSchema,
  createShelterSchema,
  followUpReportSchema,
  listFollowUpsSchema,
  listManageSchema,
  listMineSchema,
  rejectSchema,
  updateShelterSchema,
  type CreateApplicationDto,
  type CreateShelterDto,
  type FollowUpReportDto,
  type ListFollowUpsQuery,
  type ListManageQuery,
  type ListMineQuery,
  type UpdateShelterDto,
} from './adoptions.schemas.js';
import { AdoptionsService } from './adoptions.service.js';

const id = z.uuid('Id inválido');

@Controller()
export class AdoptionsController {
  constructor(private readonly adoptions: AdoptionsService) {}

  // ---------- Quien quiere adoptar ----------

  @Post('adoptions')
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createApplicationSchema }) dto: CreateApplicationDto,
  ) {
    return this.adoptions.create(user, dto);
  }

  @Get('adoptions')
  listMine(
    @CurrentUser() user: AuthUser,
    @Query({ schema: listMineSchema }) query: ListMineQuery,
  ) {
    return this.adoptions.listMine(user.id, query);
  }

  @Post('adoptions/:id/withdraw')
  withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: id }) applicationId: string,
  ) {
    return this.adoptions.withdraw(user, applicationId);
  }

  @Post('adoptions/followups/:id/report')
  report(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: id }) followUpId: string,
    @Body({ schema: followUpReportSchema }) dto: FollowUpReportDto,
  ) {
    return this.adoptions.reportFollowUp(user, followUpId, dto);
  }

  // ---------- Equipo de adopciones ----------

  @Roles(['ADOPTION_COORDINATOR'])
  @Get('manage/adoptions')
  listManage(@Query({ schema: listManageSchema }) query: ListManageQuery) {
    return this.adoptions.listManage(query);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Get('manage/adoptions/:id')
  getManage(@Param('id', { schema: id }) applicationId: string) {
    return this.adoptions.getManage(applicationId);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/adoptions/:id/review')
  review(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) applicationId: string,
  ) {
    return this.adoptions.startReview(actor, applicationId);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/adoptions/:id/approve')
  approve(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) applicationId: string,
  ) {
    return this.adoptions.approve(actor, applicationId);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/adoptions/:id/reject')
  reject(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) applicationId: string,
    @Body({ schema: rejectSchema }) dto: { reason: string },
  ) {
    return this.adoptions.reject(actor, applicationId, dto.reason);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/adoptions/:id/complete')
  complete(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) applicationId: string,
  ) {
    return this.adoptions.complete(actor, applicationId);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Get('manage/adoption-followups')
  listFollowUps(
    @Query({ schema: listFollowUpsSchema }) query: ListFollowUpsQuery,
  ) {
    return this.adoptions.listFollowUps(query);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/adoption-followups/:id/complete')
  completeFollowUp(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) followUpId: string,
    @Body({ schema: followUpReportSchema }) dto: FollowUpReportDto,
  ) {
    return this.adoptions.completeFollowUp(actor, followUpId, dto);
  }

  // ---------- Refugios aliados ----------

  @Public()
  @Get('shelters')
  shelters() {
    return this.adoptions.listShelters(true);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Get('manage/shelters')
  manageShelters() {
    return this.adoptions.listShelters(false);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Post('manage/shelters')
  createShelter(
    @CurrentUser() actor: AuthUser,
    @Body({ schema: createShelterSchema }) dto: CreateShelterDto,
  ) {
    return this.adoptions.createShelter(actor, dto);
  }

  @Roles(['ADOPTION_COORDINATOR'])
  @Patch('manage/shelters/:id')
  updateShelter(
    @CurrentUser() actor: AuthUser,
    @Param('id', { schema: id }) shelterId: string,
    @Body({ schema: updateShelterSchema }) dto: UpdateShelterDto,
  ) {
    return this.adoptions.updateShelter(actor, shelterId, dto);
  }
}
