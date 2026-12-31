module Page.Room exposing (Model, Msg, board, fromBoard, init, socket, subscriptions, update, view)

import Api
import Board
import Browser.Events
import Browser.Navigation as Nav
import Game exposing (Event(..), Phase(..), Room, Seat, Status(..))
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick)
import Html.Keyed
import Http
import Json.Decode as D
import Json.Encode as E
import Process
import Route
import Session exposing (Session, SocketEvent(..))
import Task
import Ui exposing (Icon(..))


type Link
    = Checking
    | Connected
    | Reconnecting
    | Missing


type alias Model =
    { code : String
    , link : Link

    -- Newest first. The server runs ahead of the animations, so older positions
    -- stay around until the board has caught up.
    , history : List Room
    , settled : Int
    , pending : Bool
    , reactions : List Reaction
    , nextReaction : Int
    , reacting : Bool
    , leaving : Bool
    , copied : Bool
    , rematching : Bool
    }


type alias Reaction =
    { id : Int, seat : Int, emoji : Int }


type Msg
    = Checked (Result Http.Error ())
    | SocketEvent SocketEvent
    | FromBoard Board.Msg
    | PressedRoll
    | PressedPawn Int
    | PressedStart
    | PressedShare
    | Copied Bool
    | ForgotCopy
    | ToggledReactions
    | Reacted Int
    | ReactionFaded Int
    | PressedBack
    | PressedStay
    | ConfirmedLeave
    | PressedResume
    | PressedRematch
    | PressedKey String


init : String -> ( Model, Cmd Msg )
init code =
    ( { code = code
      , link = Checking
      , history = []
      , settled = -1
      , pending = False
      , reactions = []
      , nextReaction = 0
      , reacting = False
      , leaving = False
      , copied = False
      , rematching = False
      }
    , Api.roomExists code Checked
    )


socket : SocketEvent -> Msg
socket =
    SocketEvent


fromBoard : Board.Msg -> Msg
fromBoard =
    FromBoard


subscriptions : Sub Msg
subscriptions =
    Sub.batch
        [ Session.copied Copied
        , Browser.Events.onKeyDown (D.map PressedKey keyOutsideControls)
        ]


{-| Ignore keys pressed on a focused button, which already acts on them.
-}
keyOutsideControls : D.Decoder String
keyOutsideControls =
    D.at [ "target", "tagName" ] D.string
        |> D.andThen
            (\tag ->
                if List.member tag [ "BUTTON", "INPUT", "A", "SUMMARY" ] then
                    D.fail "handled by the control"

                else
                    D.field "key" D.string
            )



-- STATE


latest : Model -> Maybe Room
latest =
    .history >> List.head


{-| The position the board is currently showing.
-}
shown : Model -> Maybe Room
shown model =
    case List.filter (\r -> r.seq <= model.settled) model.history of
        room :: _ ->
            Just room

        [] ->
            List.head (List.reverse model.history)


type Action
    = MayRoll
    | MayMove (List Int)
    | MustWait


action : Model -> Action
action model =
    case latest model of
        Just room ->
            if
                (room.status /= Playing)
                    || (room.you /= Just room.turn)
                    || model.pending
                    || (model.settled < room.seq)
                    || (model.link /= Connected)
            then
                MustWait

            else
                case room.phase of
                    ToRoll ->
                        MayRoll

                    ToMove ->
                        MayMove room.legal

                    Over ->
                        MustWait

        Nothing ->
            MustWait



-- UPDATE


update : Nav.Key -> Session -> Msg -> Model -> ( Model, Cmd Msg )
update key session msg model =
    case msg of
        Checked (Ok ()) ->
            ( { model | link = Reconnecting }
            , Session.connect session ("/api/rooms/" ++ model.code ++ "/ws") [ ( "t", E.string "join" ) ]
            )

        Checked (Err (Http.BadStatus _)) ->
            ( { model | link = Missing }, Cmd.none )

        Checked (Err _) ->
            ( { model | link = Reconnecting }
            , Process.sleep 2000 |> Task.andThen (\_ -> Task.succeed ()) |> Task.perform (\_ -> Checked (Ok ()))
            )

        SocketEvent Opened ->
            ( { model | link = Connected, pending = False }, Cmd.none )

        SocketEvent Lost ->
            ( { model | link = Reconnecting }, Cmd.none )

        SocketEvent (Received value) ->
            case D.decodeValue incoming value of
                Ok (State room) ->
                    ( receive room model, Cmd.none )

                Ok (React seat emoji) ->
                    ( { model
                        | reactions = { id = model.nextReaction, seat = seat, emoji = emoji } :: model.reactions
                        , nextReaction = model.nextReaction + 1
                      }
                    , later 2600 (ReactionFaded model.nextReaction)
                    )

                Err _ ->
                    ( model, Cmd.none )

        FromBoard (Board.Settled seq) ->
            ( { model | settled = max seq model.settled }, Cmd.none )

        FromBoard Board.TappedDie ->
            roll model

        FromBoard (Board.TappedPawn pawn) ->
            move pawn model

        PressedRoll ->
            roll model

        PressedPawn pawn ->
            move pawn model

        PressedKey pressed ->
            case ( action model, pressed ) of
                ( MayRoll, " " ) ->
                    roll model

                ( MayMove _, _ ) ->
                    String.toInt pressed |> Maybe.map (\n -> move (n - 1) model) |> Maybe.withDefault ( model, Cmd.none )

                _ ->
                    ( model, Cmd.none )

        PressedStart ->
            ( model, Session.send "start" [] )

        PressedShare ->
            ( model
            , Session.share
                { url = session.origin ++ Route.toString (Route.Room model.code)
                , text = "Join my Ludo game"
                }
            )

        Copied ok ->
            ( { model | copied = ok }, later 2500 ForgotCopy )

        ForgotCopy ->
            ( { model | copied = False }, Cmd.none )

        ToggledReactions ->
            ( { model | reacting = not model.reacting }, Cmd.none )

        Reacted emoji ->
            ( { model | reacting = False }, Session.send "react" [ ( "emoji", E.int emoji ) ] )

        ReactionFaded id ->
            ( { model | reactions = List.filter (\r -> r.id /= id) model.reactions }, Cmd.none )

        PressedBack ->
            case latest model of
                Just room ->
                    if room.status == Playing && room.you /= Nothing then
                        ( { model | leaving = True }, Cmd.none )

                    else if room.status == Lobby then
                        ( model, Cmd.batch [ Session.leave, goHome key ] )

                    else
                        ( model, goHome key )

                Nothing ->
                    ( model, goHome key )

        PressedStay ->
            ( { model | leaving = False }, Cmd.none )

        ConfirmedLeave ->
            ( model, Cmd.batch [ Session.leave, goHome key ] )

        PressedResume ->
            ( model, Session.send "back" [] )

        PressedRematch ->
            ( { model | rematching = True }, Session.send "rematch" [] )


goHome : Nav.Key -> Cmd msg
goHome key =
    Nav.pushUrl key (Route.toString Route.Home)


later : Float -> Msg -> Cmd Msg
later ms msg =
    Process.sleep ms |> Task.perform (\_ -> msg)


receive : Room -> Model -> Model
receive room model =
    let
        history =
            case model.history of
                newest :: older ->
                    if newest.seq == room.seq then
                        room :: older

                    else
                        room :: model.history

                [] ->
                    [ room ]
    in
    { model
        | history = List.take 12 history
        , pending = False
        , settled =
            -- Without events there is nothing to animate.
            if List.isEmpty room.events then
                max room.seq model.settled

            else
                model.settled
    }


roll : Model -> ( Model, Cmd Msg )
roll model =
    if action model == MayRoll then
        ( { model | pending = True }, Session.send "roll" [] )

    else
        ( model, Cmd.none )


move : Int -> Model -> ( Model, Cmd Msg )
move pawn model =
    case action model of
        MayMove legal ->
            if List.member pawn legal then
                ( { model | pending = True }, Session.send "move" [ ( "pawn", E.int pawn ) ] )

            else
                ( model, Cmd.none )

        _ ->
            ( model, Cmd.none )


type Incoming
    = State Room
    | React Int Int


incoming : D.Decoder Incoming
incoming =
    D.field "t" D.string
        |> D.andThen
            (\t ->
                case t of
                    "state" ->
                        D.map State Game.roomDecoder

                    "react" ->
                        D.map2 React (D.field "seat" D.int) (D.field "emoji" D.int)

                    _ ->
                        D.fail t
            )



-- BOARD


board : Model -> Board.Config
board model =
    case latest model of
        Just room ->
            if room.status == Lobby || List.isEmpty room.pawns then
                Board.idle

            else
                let
                    idle =
                        Board.idle

                    colors r =
                        List.filterMap .color r.seats

                    position r =
                        { seq = r.seq
                        , events = r.events
                        , colors = colors r
                        , pawns = r.pawns
                        , turn = r.turn
                        , dice = r.dice
                        , playing = r.status == Playing
                        }
                in
                { idle
                    | key = room.code
                    , positions = model.history |> List.filter (\r -> r.status /= Lobby) |> List.reverse |> List.map position
                    , view = room.you |> Maybe.andThen (\i -> room.seats |> List.drop i |> List.head) |> Maybe.andThen .color
                    , seat = Maybe.withDefault -1 room.you
                    , roll = action model == MayRoll
                    , legal =
                        case action model of
                            MayMove legal ->
                                legal

                            _ ->
                                []
                    , showcase = False
                }

        Nothing ->
            Board.idle



-- VIEW


view : Session -> Model -> Html Msg
view session model =
    case ( model.link, shown model ) of
        ( Missing, _ ) ->
            Html.main_ [ A.class "centre" ]
                [ Ui.notice "This room is gone"
                    [ Html.p [] [ text "Check the code, or start a new game. Empty rooms close after two hours." ]
                    , Ui.linkButton { label = "New game", class = "primary", href = Route.toString Route.Home }
                    ]
                ]

        ( _, Nothing ) ->
            Html.main_ [ A.class "centre" ] [ Ui.notice "Joining the room…" [] ]

        ( _, Just room ) ->
            case room.status of
                Lobby ->
                    viewLobby session model room

                _ ->
                    viewGame model room


viewLobby : Session -> Model -> Room -> Html Msg
viewLobby session model room =
    let
        missing =
            room.size - List.length room.seats
    in
    Html.main_ [ A.class "centre" ]
        [ Html.section [ A.class "panel lobby" ]
            [ Html.h2 [] [ text "Invite your friends" ]
            , Html.p [ A.class "code", A.attribute "aria-label" ("Room code " ++ String.join " " (String.split "" room.code)) ]
                [ text room.code ]
            , Html.button [ A.type_ "button", A.class "button primary", onClick PressedShare ]
                [ Ui.icon Share
                , text
                    (if model.copied then
                        "Link copied"

                     else
                        "Share invite link"
                    )
                ]
            , Html.ul [ A.class "seats" ]
                (List.indexedMap (viewLobbySeat room) room.seats
                    ++ List.repeat missing
                        (Html.li [ A.class "empty" ] [ Ui.pawn Nothing, Html.span [] [ text "Waiting for a player" ] ])
                )
            , if room.host && List.length room.seats >= 2 then
                Ui.button
                    { label = "Start with " ++ String.fromInt (List.length room.seats) ++ " players"
                    , class = "secondary"
                    , onPress = Just PressedStart
                    }

              else
                Html.p [ A.class "hint" ] [ text "The game starts by itself once every seat is taken." ]
            , Html.button [ A.type_ "button", A.class "text-button", onClick PressedBack ] [ text "Leave room" ]
            ]
        ]


viewLobbySeat : Room -> Int -> Seat -> Html Msg
viewLobbySeat room i seat =
    Html.li [ A.classList [ ( "away", not seat.online ) ] ]
        [ Ui.pawn Nothing
        , Html.span []
            [ text seat.name
            , if room.you == Just i then
                Html.small [] [ text " you" ]

              else if not seat.online then
                Html.small [] [ text " away" ]

              else
                text ""
            ]
        ]


viewGame : Model -> Room -> Html Msg
viewGame model room =
    let
        me =
            Maybe.withDefault 0 room.you

        seats =
            List.indexedMap Tuple.pair room.seats

        -- Others in turn order, starting with whoever plays after you.
        others =
            List.filter (\( i, _ ) -> i > me) seats ++ List.filter (\( i, _ ) -> i < me) seats

        mine =
            List.filter (\( i, _ ) -> i == me) seats

        chip ( i, seat ) =
            viewChip model room i seat
    in
    Html.main_ [ A.class "game" ]
        [ Html.header [ A.class "game-top" ]
            [ Ui.iconButton { label = "Leave game", icon = Back, onPress = PressedBack }
            , Html.div [ A.class "chips" ] (List.map chip others)
            ]
        , if model.link /= Connected then
            Html.p [ A.class "banner", A.attribute "role" "status" ] [ text "Connection lost. Getting you back in…" ]

          else
            text ""
        , Html.footer [ A.class "game-bottom" ]
            [ Html.p [ A.class "status", A.attribute "aria-live" "polite" ] [ text (narrate model room) ]
            , Html.div [ A.class "dock" ]
                (List.map chip mine
                    ++ (case room.you of
                            Just _ ->
                                [ viewControls model room ]

                            Nothing ->
                                [ Html.p [ A.class "hint" ] [ text "You are watching" ] ]
                       )
                )
            ]
        , if model.leaving then
            Html.div [ A.class "overlay" ]
                [ Ui.notice "Leave this game?"
                    [ Html.p [] [ text "A bot will play for you. You can come back with the same link while the game is on." ]
                    , Ui.button { label = "Keep playing", class = "primary", onPress = Just PressedStay }
                    , Ui.button { label = "Leave game", class = "secondary", onPress = Just ConfirmedLeave }
                    ]
                ]

          else if room.status == Done then
            viewResult model room

          else
            text ""
        ]


viewControls : Model -> Room -> Html Msg
viewControls model room =
    let
        mySeatIsBot =
            room.you |> Maybe.andThen (\i -> List.head (List.drop i room.seats)) |> Maybe.map .bot |> Maybe.withDefault False
    in
    Html.div [ A.class "controls" ]
        [ Html.div [ A.class "react" ]
            [ Ui.iconButton { label = "Send a reaction", icon = Smile, onPress = ToggledReactions }
            , if model.reacting then
                Html.div [ A.class "reaction-menu" ]
                    (List.indexedMap
                        (\i ( emoji, name ) ->
                            Html.button [ A.type_ "button", A.attribute "aria-label" name, onClick (Reacted i) ] [ text emoji ]
                        )
                        emojis
                    )

              else
                text ""
            ]
        , if mySeatIsBot && room.status == Playing then
            Ui.button { label = "Take back over", class = "primary roll", onPress = Just PressedResume }

          else
            case action model of
                MayRoll ->
                    Ui.button { label = "Roll", class = "primary roll", onPress = Just PressedRoll }

                MayMove legal ->
                    Html.div [ A.class "choices", A.attribute "role" "group", A.attribute "aria-label" "Choose a pawn to move" ]
                        (List.map
                            (\pawn ->
                                Html.button [ A.type_ "button", A.class "choice", onClick (PressedPawn pawn) ]
                                    [ text (describePawn room pawn) ]
                            )
                            legal
                        )

                MustWait ->
                    Ui.button { label = "Roll", class = "primary roll", onPress = Nothing }
        ]


{-| Short label for a pawn button: where it stands.
-}
describePawn : Room -> Int -> String
describePawn room pawn =
    let
        at =
            room.you
                |> Maybe.andThen (\i -> List.head (List.drop i room.pawns))
                |> Maybe.andThen (List.drop pawn >> List.head)
                |> Maybe.withDefault Game.yard
    in
    if at == Game.yard then
        "Bring out"

    else
        String.fromInt (Game.home - at) ++ " to go"


viewChip : Model -> Room -> Int -> Seat -> Html Msg
viewChip model room i seat =
    let
        active =
            room.status == Playing && room.turn == i

        finished =
            room.pawns |> List.drop i |> List.head |> Maybe.map Game.pawnsHome |> Maybe.withDefault 0

        note =
            if seat.place > 0 then
                Game.ordinal seat.place

            else if seat.bot then
                "bot"

            else if room.you == Just i then
                "you"

            else
                ""
    in
    Html.div
        [ A.class ("chip " ++ Game.colorClass seat.color)
        , A.classList [ ( "active", active ), ( "bot", seat.bot ) ]
        ]
        [ Ui.pawn seat.color
        , Html.div [ A.class "chip-text" ]
            [ Html.span [ A.class "name" ] [ text seat.name ]
            , Html.span [ A.class "progress", A.attribute "aria-label" (String.fromInt finished ++ " of 4 pawns home") ]
                (List.map (\n -> Html.i [ A.classList [ ( "in", n <= finished ) ] ] []) (List.range 1 4)
                    ++ [ Html.small [] [ text note ] ]
                )
            ]
        , if active && not seat.bot then
            viewTimer model room

          else
            text ""
        , Html.Keyed.node "div"
            [ A.class "bubbles" ]
            (model.reactions
                |> List.filter (\r -> r.seat == i)
                |> List.map (\r -> ( String.fromInt r.id, Html.span [] [ text (emojiAt r.emoji) ] ))
            )
        ]


{-| A bar that drains over the turn. Keyed so each turn restarts the animation.
-}
viewTimer : Model -> Room -> Html Msg
viewTimer model room =
    let
        running =
            (latest model |> Maybe.map .seq) == Just room.seq
    in
    Html.Keyed.node "div"
        [ A.class "timer" ]
        (if running then
            [ ( String.fromInt room.seq
              , Html.i [ A.style "animation-duration" (String.fromInt room.left ++ "ms") ] []
              )
            ]

         else
            []
        )


viewResult : Model -> Room -> Html Msg
viewResult model room =
    let
        placed =
            room.seats |> List.indexedMap Tuple.pair |> List.sortBy (\( _, s ) -> s.place)

        won =
            room.you |> Maybe.andThen (\i -> List.head (List.drop i room.seats)) |> Maybe.map (.place >> (==) 1) |> Maybe.withDefault False

        winner =
            placed |> List.head |> Maybe.map (Tuple.second >> .name) |> Maybe.withDefault ""
    in
    Html.div [ A.class "overlay result" ]
        [ Html.section [ A.class "panel notice" ]
            [ Html.h2 []
                [ text
                    (if room.abandoned then
                        "Game abandoned"

                     else if won then
                        "You won!"

                     else
                        winner ++ " won"
                    )
                ]
            , if room.abandoned then
                Html.p [] [ text "Everyone left before it was finished." ]

              else
                Html.ol [ A.class "standings" ]
                    (List.map
                        (\( i, seat ) ->
                            Html.li [ A.classList [ ( "me", room.you == Just i ) ] ]
                                [ Html.b [] [ text (Game.ordinal seat.place) ]
                                , Ui.pawn seat.color
                                , Html.span [] [ text seat.name ]
                                , Html.small [] [ text (captures seat.captures) ]
                                ]
                        )
                        placed
                    )
            , case ( room.rematch, room.you ) of
                ( Just code, _ ) ->
                    Ui.linkButton { label = "Join the rematch", class = "primary", href = Route.toString (Route.Room code) }

                ( Nothing, Just _ ) ->
                    Ui.button
                        { label =
                            if model.rematching then
                                "Setting up…"

                            else
                                "Rematch"
                        , class = "primary"
                        , onPress =
                            if model.rematching then
                                Nothing

                            else
                                Just PressedRematch
                        }

                _ ->
                    text ""
            , Ui.linkButton { label = "Watch the replay", class = "secondary", href = Route.toString (Route.Replay room.code) }
            , Html.a [ A.class "text-button", A.href (Route.toString Route.Home) ] [ text "Back to start" ]
            ]
        ]


captures : Int -> String
captures n =
    if n == 1 then
        "1 capture"

    else
        String.fromInt n ++ " captures"


narrate : Model -> Room -> String
narrate model room =
    let
        name i =
            if room.you == Just i then
                "You"

            else
                room.seats |> List.drop i |> List.head |> Maybe.map .name |> Maybe.withDefault "Someone"

        lost =
            List.filterMap
                (\event ->
                    case event of
                        LostTurn seat "three" ->
                            Just (name seat ++ " rolled a third 6 and lost the turn. ")

                        LostTurn seat _ ->
                            Just (name seat ++ " had no move. ")

                        _ ->
                            Nothing
                )
                room.events
                |> String.concat

        caughtUp =
            (latest model |> Maybe.map .seq) == Just room.seq
    in
    if room.status /= Playing then
        ""

    else if room.you == Just room.turn then
        case room.phase of
            ToRoll ->
                lost ++ "Your turn"

            _ ->
                if caughtUp then
                    "You rolled " ++ String.fromInt room.dice ++ ". Choose a pawn"

                else
                    "You rolled " ++ String.fromInt room.dice

    else
        lost
            ++ name room.turn
            ++ (if room.phase == ToMove then
                    " rolled " ++ String.fromInt room.dice

                else
                    " is rolling"
               )


emojis : List ( String, String )
emojis =
    [ ( "👏", "Applause" ), ( "😂", "Laugh" ), ( "😮", "Surprise" ), ( "😢", "Cry" ), ( "😡", "Angry" ), ( "🔥", "Fire" ), ( "🍀", "Lucky" ), ( "👋", "Wave" ) ]


emojiAt : Int -> String
emojiAt i =
    emojis |> List.drop i |> List.head |> Maybe.map Tuple.first |> Maybe.withDefault ""
