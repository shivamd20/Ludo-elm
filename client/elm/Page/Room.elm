module Page.Room exposing (Model, Msg, board, fromBoard, init, socket, subscriptions, update, view)

import Api
import Board exposing (Moment(..))
import Browser.Events
import Browser.Navigation as Nav
import Family exposing (Cue(..), Face)
import Game exposing (Corner(..), Event(..), Option, Phase(..), Room, Seat, Status(..))
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick)
import Html.Keyed
import Http
import Json.Decode as D
import Json.Encode as E
import Process
import Profile
import Route
import Session exposing (Session, SocketEvent(..))
import Task
import Treasure exposing (Item)
import Ui exposing (Icon(..))
import Url
import Words exposing (Lang, pick)


type Link
    = Checking
      -- Someone invited this player, and we do not know their name yet.
    | Introducing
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

    -- The last position this player was told is theirs to play.
    , announced : Int
    , pending : Bool
    , reactions : List Reaction

    -- At most one speech bubble at a time, so lines never overlap.
    , bubble : Maybe Bubble
    , shout : Maybe Shout
    , count : Int

    -- Lines said and slow turns so far, so that nobody repeats themselves or nags.
    , lines : Int
    , waits : Int
    , reacting : Bool
    , leaving : Bool
    , copied : Bool
    , rematching : Bool
    , reward : Maybe Reward
    }


type alias Reaction =
    { id : Int, seat : Int, emoji : Int }


type alias Bubble =
    { id : Int, seat : Int, text : String }


{-| Large words over the board: the number rolled, or what just happened.
-}
type alias Shout =
    { id : Int, text : String, big : Bool }


type alias Reward =
    { lamps : Int, item : Maybe Item }


type Msg
    = Checked (Result Http.Error { invitation : Bool })
    | ProfileMsg Profile.Msg
    | PressedJoin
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
    | BubbleFaded Int
    | ShoutFaded Int
    | Waited Int
    | PressedBack
    | PressedStay
    | ConfirmedLeave
    | PressedResume
    | PressedRematch
    | PickedItem Item
    | PressedKey String


init : String -> ( Model, Cmd Msg )
init code =
    ( { code = code
      , link = Checking
      , history = []
      , settled = -1
      , announced = -1
      , pending = False
      , reactions = []
      , bubble = Nothing
      , shout = Nothing
      , count = 0
      , lines = 0
      , waits = 0
      , reacting = False
      , leaving = False
      , copied = False
      , rematching = False
      , reward = Nothing
      }
    , Api.aboutRoom code Checked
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
      -- Each choice stands for every pawn that would make the same move.
    | MayMove (List Option)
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
                        MayMove room.options

                    Over ->
                        MustWait

        Nothing ->
            MustWait


{-| Moves that really differ: pawns waiting on the same square count once.
-}
choices : List Option -> List Option
choices options =
    List.foldl
        (\option kept ->
            if List.any (\o -> o.from == option.from) kept then
                kept

            else
                option :: kept
        )
        []
        options
        |> List.reverse


seatAt : Int -> Room -> Maybe Seat
seatAt i room =
    room.seats |> List.drop i |> List.head



-- UPDATE


update : Nav.Key -> Session -> Msg -> Model -> ( Model, Session, Cmd Msg )
update key session msg model =
    let
        same ( next, cmd ) =
            ( next, session, cmd )
    in
    case msg of
        Checked (Ok { invitation }) ->
            if invitation && session.name == "" && not session.met then
                same ( { model | link = Introducing }, Cmd.none )

            else
                same (join session model)

        Checked (Err (Http.BadStatus _)) ->
            same ( { model | link = Missing }, Cmd.none )

        Checked (Err _) ->
            same
                ( { model | link = Reconnecting }
                , Process.sleep 2000 |> Task.perform (\_ -> Checked (Ok { invitation = False }))
                )

        ProfileMsg sub ->
            let
                next =
                    Profile.update sub session
            in
            ( model, next, Session.save next )

        PressedJoin ->
            let
                next =
                    { session | met = True }

                ( joined, cmd ) =
                    join next model
            in
            ( joined, next, Cmd.batch [ Session.save next, cmd ] )

        SocketEvent Opened ->
            same ( { model | link = Connected, pending = False }, Cmd.none )

        SocketEvent Lost ->
            same ( { model | link = Reconnecting }, Cmd.none )

        SocketEvent (Received value) ->
            case D.decodeValue incoming value of
                Ok (State room) ->
                    received key session room model

                Ok (React seat n) ->
                    if n < List.length emojis then
                        same
                            ( { model
                                | reactions = { id = model.count, seat = seat, emoji = n } :: model.reactions
                                , count = model.count + 1
                              }
                            , later 2600 (ReactionFaded model.count)
                            )

                    else
                        same (utter seat (phraseAt session.lang (n - List.length emojis)) model)

                Err _ ->
                    same ( model, Cmd.none )

        FromBoard (Board.Settled seq) ->
            same (ready session { model | settled = max seq model.settled })

        FromBoard Board.TappedDie ->
            roll session model

        FromBoard (Board.TappedPawn pawn) ->
            move session pawn model

        FromBoard (Board.Happened moment) ->
            same (react session moment model)

        PressedRoll ->
            roll session model

        PressedPawn pawn ->
            move session pawn model

        PressedKey pressed ->
            case ( action model, pressed ) of
                ( MayRoll, " " ) ->
                    roll session model

                ( MayMove options, _ ) ->
                    String.toInt pressed
                        |> Maybe.andThen (\n -> choices options |> List.drop (n - 1) |> List.head)
                        |> Maybe.map (\option -> move session option.pawn model)
                        |> Maybe.withDefault (same ( model, Cmd.none ))

                _ ->
                    same ( model, Cmd.none )

        PressedStart ->
            same ( model, Session.send "start" [] )

        PressedShare ->
            same ( model, Session.share { url = inviteUrl session model, text = invitationText session.lang } )

        Copied ok ->
            same ( { model | copied = ok }, later 2500 ForgotCopy )

        ForgotCopy ->
            same ( { model | copied = False }, Cmd.none )

        ToggledReactions ->
            same ( { model | reacting = not model.reacting }, Cmd.none )

        Reacted n ->
            same ( { model | reacting = False }, Session.send "react" [ ( "emoji", E.int n ) ] )

        ReactionFaded id ->
            same ( { model | reactions = List.filter (\r -> r.id /= id) model.reactions }, Cmd.none )

        BubbleFaded id ->
            if Maybe.map .id model.bubble == Just id then
                same ( { model | bubble = Nothing }, Cmd.none )

            else
                same ( model, Cmd.none )

        ShoutFaded id ->
            if Maybe.map .id model.shout == Just id then
                same ( { model | shout = Nothing }, Cmd.none )

            else
                same ( model, Cmd.none )

        Waited seq ->
            -- Taking your time is fine: only every third slow turn gets a remark.
            if (action model == MustWait) || Maybe.map .seq (latest model) /= Just seq then
                same ( model, Cmd.none )

            else if modBy 3 model.waits == 0 then
                same (hurry session { model | waits = model.waits + 1 })

            else
                same ( { model | waits = model.waits + 1 }, Cmd.none )

        PressedBack ->
            case latest model of
                Just room ->
                    if room.status == Playing && room.you /= Nothing then
                        same ( { model | leaving = True }, Cmd.none )

                    else if room.status == Lobby then
                        same ( model, Cmd.batch [ Session.leave, goHome key ] )

                    else
                        same ( model, goHome key )

                Nothing ->
                    same ( model, goHome key )

        PressedStay ->
            same ( { model | leaving = False }, Cmd.none )

        ConfirmedLeave ->
            same ( model, Cmd.batch [ Session.leave, goHome key ] )

        PressedResume ->
            same ( model, Session.send "back" [] )

        PressedRematch ->
            same ( { model | rematching = True }, Session.send "rematch" [] )

        PickedItem item ->
            let
                next =
                    Treasure.choose item session
            in
            ( model, next, Session.save next )


join : Session -> Model -> ( Model, Cmd Msg )
join session model =
    ( { model | link = Reconnecting }
    , Session.connect session ("/api/rooms/" ++ model.code ++ "/ws") [ ( "t", E.string "join" ) ]
    )


goHome : Nav.Key -> Cmd msg
goHome key =
    Nav.pushUrl key (Route.toString Route.Home)


later : Float -> Msg -> Cmd Msg
later ms msg =
    Process.sleep ms |> Task.perform (\_ -> msg)


received : Nav.Key -> Session -> Room -> Model -> ( Model, Session, Cmd Msg )
received key session room old =
    let
        model =
            receive room old

        ( next, cmd ) =
            if List.isEmpty room.events then
                ready session model

            else
                ( model, Cmd.none )

        place =
            room.you |> Maybe.andThen (\i -> seatAt i room) |> Maybe.map .place |> Maybe.withDefault 0
    in
    case ( old.rematching, room.rematch ) of
        ( True, Just code ) ->
            -- This player asked for another game, so take them straight there.
            ( next, session, Nav.pushUrl key (Route.toString (Route.Room code)) )

        _ ->
            if room.status == Done && not room.abandoned && place > 0 && not (List.member room.code session.credited) then
                let
                    lamps =
                        if place == 1 then
                            3

                        else
                            1

                    richer =
                        { session | lamps = session.lamps + lamps, credited = room.code :: session.credited }
                in
                ( { next | reward = Just { lamps = lamps, item = Treasure.unlockedBetween session.lamps richer.lamps } }
                , richer
                , Cmd.batch [ cmd, Session.save richer ]
                )

            else
                ( next, session, cmd )


receive : Room -> Model -> Model
receive room model =
    let
        history =
            case model.history of
                newest :: older ->
                    if newest.seq == room.seq then
                        -- The same position again, because someone came or went. Keep how it was reached.
                        { room
                            | events =
                                if List.isEmpty room.events then
                                    newest.events

                                else
                                    room.events
                        }
                            :: older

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
            if List.isEmpty room.events && Maybe.map .seq (latest model) /= Just room.seq then
                max room.seq model.settled

            else
                model.settled
    }


{-| The board has caught up. If it is this player's move, say so.
-}
ready : Session -> Model -> ( Model, Cmd Msg )
ready session model =
    let
        seq =
            latest model |> Maybe.map .seq |> Maybe.withDefault -1

        say =
            Session.speak session { who = Nothing, after = True }
    in
    if seq == model.announced then
        ( model, Cmd.none )

    else
        case action model of
            MayRoll ->
                ( { model | announced = seq }
                , Cmd.batch
                    [ say
                        (if session.rolls < 3 then
                            pick session.lang "आपकी बारी है। पासा फेंकिए।" "Your turn. Roll the die."

                         else
                            pick session.lang "आपकी बारी" "Your turn"
                        )
                    , later 9000 (Waited seq)
                    ]
                )

            MayMove _ ->
                ( { model | announced = seq }
                , Cmd.batch
                    [ if session.choices < 2 then
                        say (pick session.lang "जिस मोहरे को चलाना है, उसे छुइए।" "Touch the pawn you want to move.")

                      else
                        Cmd.none
                    , later 9000 (Waited seq)
                    ]
                )

            MustWait ->
                ( model, Cmd.none )


{-| Halfway through a turn, someone gets impatient.
-}
hurry : Session -> Model -> ( Model, Cmd Msg )
hurry session model =
    let
        some =
            latest model |> Maybe.map relatives |> Maybe.withDefault []
    in
    case some |> List.drop (modBy (max 1 (List.length some)) (model.waits // 3)) |> List.head of
        Just ( i, face ) ->
            line session i face Hurry model

        Nothing ->
            ( model, Session.speak session { who = Nothing, after = True } (pick session.lang "आपकी बारी है" "It is your turn") )


{-| Computer players at the table.
-}
relatives : Room -> List ( Int, Face )
relatives room =
    room.seats
        |> List.indexedMap Tuple.pair
        |> List.filterMap
            (\( i, seat ) ->
                if seat.computer then
                    Just ( i, seat.face )

                else
                    Nothing
            )


react : Session -> Moment -> Model -> ( Model, Cmd Msg )
react session moment model =
    let
        lang =
            session.lang

        w =
            pick lang

        room =
            latest model

        computer i =
            room
                |> Maybe.andThen (seatAt i)
                |> Maybe.andThen
                    (\seat ->
                        if seat.computer then
                            Just seat.face

                        else
                            Nothing
                    )

        me i =
            Maybe.andThen .you room == Just i

        chat i cue ( next, cmd ) =
            case computer i of
                Just face ->
                    let
                        ( talking, more ) =
                            line session i face cue next
                    in
                    ( talking, Cmd.batch [ cmd, more ] )

                Nothing ->
                    ( next, cmd )

        narrate words ( next, cmd ) =
            ( next, Cmd.batch [ cmd, Session.speak session { who = Nothing, after = False } words ] )

        -- Someone at the table who is not in the middle of this.
        bystander taken =
            room |> Maybe.map relatives |> Maybe.withDefault [] |> List.filter (\( i, _ ) -> not (List.member i taken)) |> List.head |> Maybe.map Tuple.first
    in
    case moment of
        Landed seat 6 ->
            shout (w "छक्का!" "Six!") True model
                |> (if computer seat /= Nothing && modBy 2 model.count == 0 then
                        chat seat RolledSix

                    else
                        narrate (Words.number lang 6)
                   )

        Landed _ value ->
            shout (String.fromInt value) False model |> narrate (Words.number lang value)

        ThreeSixes _ ->
            shout (w "तीन छक्के! बारी गई" "Three sixes! Turn lost") True model |> narrate (w "तीन छक्के, बारी गई" "Three sixes, turn lost")

        Took seat other ->
            shout
                (if me seat then
                    w "वाह! काट दिया!" "Got one!"

                 else if me other then
                    w "अरे! मोहरा कट गया" "Oh no! Captured"

                 else
                    w "काट दिया!" "Captured!"
                )
                True
                model
                |> (if computer seat /= Nothing then
                        chat seat Captured

                    else if computer other /= Nothing then
                        chat other WasCaptured

                    else
                        narrate
                            (if me seat then
                                w "वाह! काट दिया!" "Got one!"

                             else
                                w "मोहरा कट गया" "Captured"
                            )
                   )

        GotHome seat ->
            shout (w "घर पहुँचा!" "Home!") True model
                |> (if computer seat /= Nothing then
                        chat seat ReachedHome

                    else
                        case ( me seat, bystander [ seat ] ) of
                            ( True, Just i ) ->
                                chat i Praise

                            _ ->
                                narrate (w "मोहरा घर पहुँच गया" "Pawn home")
                   )

        Placed seat 1 ->
            shout
                (if me seat then
                    w "आपकी जीत!" "You win!"

                 else
                    w "जीत!" "Winner!"
                )
                True
                model
                |> (if computer seat /= Nothing then
                        chat seat Won

                    else if me seat then
                        narrate (w "बधाई हो! आपकी जीत हुई!" "Congratulations! You won!")

                    else
                        narrate (w "खेल ख़त्म" "Game over")
                   )

        Placed _ _ ->
            ( model, Cmd.none )

        Stuck _ ->
            ( model, Cmd.none )

        CameOut _ ->
            ( model, Cmd.none )


shout : String -> Bool -> Model -> ( Model, Cmd Msg )
shout words big model =
    ( { model | shout = Just { id = model.count, text = words, big = big }, count = model.count + 1 }
    , later
        (if big then
            1700

         else
            1000
        )
        (ShoutFaded model.count)
    )


line : Session -> Int -> Face -> Cue -> Model -> ( Model, Cmd Msg )
line session seat face cue model =
    let
        words =
            Family.says session.lang face cue model.lines

        ( next, cmd ) =
            utter seat words { model | lines = model.lines + 1 }
    in
    ( next, Cmd.batch [ cmd, Session.speak session { who = Just face, after = False } words ] )


utter : Int -> String -> Model -> ( Model, Cmd Msg )
utter seat words model =
    ( { model | bubble = Just { id = model.count, seat = seat, text = words }, count = model.count + 1 }
    , later 3800 (BubbleFaded model.count)
    )


roll : Session -> Model -> ( Model, Session, Cmd Msg )
roll session model =
    if action model == MayRoll then
        let
            next =
                { session | rolls = session.rolls + 1 }
        in
        ( { model | pending = True, reacting = False }
        , next
        , Cmd.batch
            [ Session.send "roll" []
            , if next.rolls <= 10 then
                Session.save next

              else
                Cmd.none
            ]
        )

    else
        ( model, session, Cmd.none )


move : Session -> Int -> Model -> ( Model, Session, Cmd Msg )
move session pawn model =
    case action model of
        MayMove options ->
            if List.any (\o -> o.pawn == pawn) options then
                let
                    next =
                        { session | choices = session.choices + 1 }
                in
                ( { model | pending = True, reacting = False }
                , next
                , Cmd.batch
                    [ Session.send "move" [ ( "pawn", E.int pawn ) ]
                    , if next.choices <= 5 then
                        Session.save next

                      else
                        Cmd.none
                    ]
                )

            else
                ( model, session, Cmd.none )

        _ ->
            ( model, session, Cmd.none )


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

                    position r =
                        { seq = r.seq
                        , events = r.events
                        , colors = List.filterMap .color r.seats
                        , pawns = r.pawns
                        , turn = r.turn
                        , dice = r.dice
                        , playing = r.status == Playing
                        }

                    offered options =
                        let
                            distinct =
                                choices options

                            number option =
                                if List.length distinct < 2 then
                                    0

                                else
                                    distinct
                                        |> List.indexedMap Tuple.pair
                                        |> List.filter (\( _, o ) -> o.pawn == option.pawn)
                                        |> List.head
                                        |> Maybe.map (Tuple.first >> (+) 1)
                                        |> Maybe.withDefault 0
                        in
                        List.map
                            (\o -> { pawn = o.pawn, to = o.to, captures = not (List.isEmpty o.hits), label = number o })
                            options
                in
                { idle
                    | key = room.code
                    , positions = model.history |> List.filter (\r -> r.status /= Lobby) |> List.reverse |> List.map position
                    , view = myColor room
                    , seat = Maybe.withDefault -1 room.you
                    , roll = action model == MayRoll
                    , options =
                        case action model of
                            MayMove options ->
                                offered options

                            _ ->
                                []
                    , dolls = List.map (\seat -> { face = seat.face, look = seat.look }) room.seats
                    , showcase = False
                }

        Nothing ->
            Board.idle


myColor : Room -> Maybe Game.Color
myColor room =
    room.you |> Maybe.andThen (\i -> seatAt i room) |> Maybe.andThen .color



-- VIEW


view : Session -> Model -> Html Msg
view session model =
    let
        w =
            pick session.lang
    in
    case ( model.link, shown model ) of
        ( Missing, _ ) ->
            Html.main_ [ A.class "centre" ]
                [ Ui.notice (w "यह खेल अब नहीं है" "This game is gone")
                    [ Html.p [] [ text (w "कोड एक बार देख लें, या नया खेल शुरू करें। ख़ाली खेल दो घंटे बाद बंद हो जाता है।" "Check the code, or start a new game. Empty games close after two hours.") ]
                    , Ui.linkButton { label = w "नया खेल" "New game", class = "primary", href = Route.toString Route.Home }
                    ]
                ]

        ( Introducing, _ ) ->
            Html.main_ [ A.class "centre" ]
                [ Ui.notice (w "आइए, लूडो खेलें!" "Come, let us play Ludo!")
                    (List.map (Html.map ProfileMsg) (Profile.view { voice = False } session)
                        ++ [ Ui.button { label = w "आगे बढ़ें" "Continue", class = "primary", onPress = Just PressedJoin } ]
                    )
                ]

        ( _, Nothing ) ->
            Html.main_ [ A.class "centre" ] [ Ui.notice (w "खेल में जा रहे हैं…" "Joining the game…") [] ]

        ( _, Just room ) ->
            case room.status of
                Lobby ->
                    viewLobby session model room

                _ ->
                    viewGame session model room


inviteUrl : Session -> Model -> String
inviteUrl session model =
    session.origin ++ Route.toString (Route.Room model.code)


invitationText : Lang -> String
invitationText lang =
    pick lang "आइए, मेरे साथ लूडो खेलिए! इस लिंक को दबाइए:" "Come and play Ludo with me! Tap this link:"


viewLobby : Session -> Model -> Room -> Html Msg
viewLobby session model room =
    let
        w =
            pick session.lang

        here =
            List.length room.seats
    in
    Html.main_ [ A.class "centre" ]
        [ Html.section [ A.class "panel notice lobby" ]
            [ Html.h2 [] [ text (w "अपनों को बुलाएँ" "Invite your people") ]
            , Html.a
                [ A.class "button big whatsapp"
                , A.href ("https://wa.me/?text=" ++ Url.percentEncode (invitationText session.lang ++ " " ++ inviteUrl session model))
                , A.target "_blank"
                , A.rel "noopener"
                ]
                [ Ui.icon Chat
                , Html.span []
                    [ Html.strong [] [ text (w "WhatsApp पर भेजें" "Send on WhatsApp") ]
                    , Html.small [] [ text (w "फिर इसी पन्ने पर लौट आएँ" "Then come back to this page") ]
                    ]
                ]
            , Html.ul [ A.class "seats" ]
                (List.indexedMap (viewLobbySeat session.lang room) room.seats
                    ++ List.repeat (room.size - here)
                        (Html.li [ A.class "empty" ] [ Ui.icon People, Html.span [] [ text (w "इंतज़ार है…" "Waiting…") ] ])
                )
            , if room.host && here >= 2 then
                Ui.button
                    { label = w (String.fromInt here ++ " लोगों के साथ शुरू करें") ("Start with " ++ String.fromInt here ++ " players")
                    , class = "primary"
                    , onPress = Just PressedStart
                    }

              else
                Html.p [ A.class "hint" ] [ text (w "सबके आते ही खेल अपने आप शुरू होगा।" "The game starts on its own once everyone has come.") ]
            , Html.p [ A.class "code" ]
                [ Html.span [] [ text (w "खेल का कोड " "Game code ") ], Html.strong [] [ text room.code ] ]
            , Html.div [ A.class "row" ]
                [ Html.button [ A.type_ "button", A.class "text-button", onClick PressedShare ]
                    [ text
                        (if model.copied then
                            w "लिंक कॉपी हो गया" "Link copied"

                         else
                            w "और तरह से भेजें" "Send another way"
                        )
                    ]
                , Html.button [ A.type_ "button", A.class "text-button", onClick PressedBack ] [ text (w "वापस जाएँ" "Go back") ]
                ]
            ]
        ]


viewLobbySeat : Lang -> Room -> Int -> Seat -> Html Msg
viewLobbySeat lang room i seat =
    Html.li [ A.classList [ ( "away", not seat.online ) ] ]
        [ Ui.portrait seat.face
        , Html.span []
            [ text (Game.nameOf lang seat)
            , if room.you == Just i then
                Html.small [] [ text (pick lang " (आप)" " (you)") ]

              else if not seat.online then
                Html.small [] [ text (pick lang " (अभी नहीं हैं)" " (away)") ]

              else
                text ""
            ]
        ]


viewGame : Session -> Model -> Room -> Html Msg
viewGame session model room =
    let
        w =
            pick session.lang
    in
    Html.main_ [ A.class "game" ]
        [ Html.header [ A.class "game-top" ]
            [ Ui.iconButton { label = w "खेल छोड़ें" "Leave game", icon = Back, onPress = PressedBack } ]
        , Html.div [ A.class "table" ] (List.indexedMap (viewPlate session model room) room.seats)
        , Html.Keyed.node "div"
            [ A.class "shouts", A.attribute "aria-hidden" "true" ]
            (case model.shout of
                Just s ->
                    [ ( String.fromInt s.id, Html.span [ A.classList [ ( "big", s.big ) ] ] [ text s.text ] ) ]

                Nothing ->
                    []
            )
        , if model.link /= Connected then
            Html.p [ A.class "banner", A.attribute "role" "status" ]
                [ text (w "इंटरनेट टूट गया। दोबारा जोड़ रहे हैं…" "Connection lost. Getting you back in…") ]

          else
            text ""
        , viewHand session model
        , Html.footer [ A.class "game-bottom" ]
            [ Html.p [ A.class "status", A.attribute "aria-live" "polite" ] [ text (caption session model room) ]
            , case room.you of
                Just _ ->
                    viewControls session model room

                Nothing ->
                    Html.p [ A.class "hint" ] [ text (w "आप खेल देख रहे हैं" "You are watching") ]
            ]
        , if model.leaving then
            Ui.sheet { onClose = PressedStay, closeLabel = w "खेलते रहें" "Keep playing" }
                [ Html.h2 [] [ text (w "खेल छोड़ना है?" "Leave this game?") ]
                , Html.p []
                    [ text
                        (if room.solo then
                            w "यह खेल यहीं ख़त्म हो जाएगा।" "This game will end here."

                         else
                            w "आपकी जगह कंप्यूटर खेलेगा। खेल चलने तक इसी लिंक से लौट सकते हैं।" "The computer will play for you. You can come back with the same link while the game is on."
                        )
                    ]
                , Ui.button { label = w "खेलते रहें" "Keep playing", class = "primary", onPress = Just PressedStay }
                , Ui.button { label = w "खेल छोड़ें" "Leave game", class = "secondary", onPress = Just ConfirmedLeave }
                ]

          else if room.status == Done then
            viewResult session model room

          else
            text ""
        ]


{-| A hand that shows a newcomer where to tap, on the first few turns only.
-}
viewHand : Session -> Model -> Html msg
viewHand session model =
    let
        hand place =
            Html.div [ A.class ("hand " ++ place), A.attribute "aria-hidden" "true" ] [ text "👆" ]
    in
    case action model of
        MayRoll ->
            if session.rolls < 3 then
                hand "at-button"

            else
                text ""

        MayMove _ ->
            if session.choices < 2 then
                hand "at-pawn"

            else
                text ""

        MustWait ->
            text ""


viewControls : Session -> Model -> Room -> Html Msg
viewControls session model room =
    let
        w =
            pick session.lang

        mine =
            room.you |> Maybe.andThen (\i -> seatAt i room)

        rollButton onPress =
            Html.button
                (A.type_ "button"
                    :: A.class "button primary roll"
                    :: (case onPress of
                            Just msg ->
                                [ onClick msg ]

                            Nothing ->
                                [ A.disabled True ]
                       )
                )
                [ text (w "पासा फेंकें" "Roll") ]
    in
    Html.div [ A.class "controls" ]
        [ if room.solo then
            text ""

          else
            Html.div [ A.class "react" ]
                [ Ui.iconButton { label = w "कुछ कहें" "Say something", icon = Smile, onPress = ToggledReactions }
                , if model.reacting then
                    viewReactions session.lang

                  else
                    text ""
                ]
        , if (Maybe.map .bot mine |> Maybe.withDefault False) && room.status == Playing then
            Ui.button { label = w "अब मुझे खेलने दें" "Let me play", class = "primary roll", onPress = Just PressedResume }

          else
            case action model of
                MayRoll ->
                    rollButton (Just PressedRoll)

                MayMove options ->
                    let
                        distinct =
                            choices options
                    in
                    Html.div [ A.class "choices", A.attribute "role" "group", A.attribute "aria-label" (w "मोहरा चुनें" "Choose a pawn to move") ]
                        (List.indexedMap
                            (\i option ->
                                Html.button [ A.type_ "button", A.class "choice", onClick (PressedPawn option.pawn) ]
                                    [ if List.length distinct > 1 then
                                        Html.b [] [ text (String.fromInt (i + 1)) ]

                                      else
                                        text ""
                                    , Html.span [] [ text (describe session.lang room option) ]
                                    ]
                            )
                            distinct
                        )

                MustWait ->
                    rollButton Nothing
        ]


viewReactions : Lang -> Html Msg
viewReactions lang =
    Html.div [ A.class "reaction-menu" ]
        [ Html.div [ A.class "emojis" ]
            (List.indexedMap
                (\i ( emoji, ( hindi, english ) ) ->
                    Html.button [ A.type_ "button", A.attribute "aria-label" (pick lang hindi english), onClick (Reacted i) ] [ text emoji ]
                )
                emojis
            )
        , Html.div [ A.class "phrases" ]
            (List.indexedMap
                (\i ( hindi, english ) ->
                    Html.button [ A.type_ "button", onClick (Reacted (i + List.length emojis)) ] [ text (pick lang hindi english) ]
                )
                phrases
            )
        ]


{-| What a move would do, in the fewest words.
-}
describe : Lang -> Room -> Option -> String
describe lang room option =
    let
        w =
            pick lang
    in
    case option.hits of
        victim :: _ ->
            let
                name =
                    seatAt victim room |> Maybe.map (Game.nameOf lang) |> Maybe.withDefault ""
            in
            w (name ++ " को काटें") ("Take " ++ name)

        [] ->
            if option.to == Game.home then
                w "घर पहुँचाएँ" "Bring home"

            else if option.from == Game.yard then
                w "बाहर निकालें" "Bring out"

            else if option.to > 50 && option.from <= 50 then
                w "घर की गली में" "Into the home lane"

            else if option.safe && option.to <= 50 then
                w "★ पर (सुरक्षित)" "To a safe ★"

            else
                Words.steps lang (option.to - option.from)


{-| A player's name plate, placed beside their doll by the board; see BoardScene.publish.
-}
viewPlate : Session -> Model -> Room -> Int -> Seat -> Html Msg
viewPlate session model room i seat =
    let
        w =
            pick session.lang

        active =
            room.status == Playing && room.turn == i

        finished =
            room.pawns |> List.drop i |> List.head |> Maybe.map Game.pawnsHome |> Maybe.withDefault 0

        note =
            if seat.place > 0 then
                Words.ordinal session.lang seat.place

            else if seat.bot && not seat.computer then
                w "कंप्यूटर" "computer"

            else
                ""

        corner =
            seat.color
                |> Maybe.map (Game.corner (myColor room))
                |> Maybe.map
                    (\c ->
                        case c of
                            NearLeft ->
                                "near left"

                            FarLeft ->
                                "far left"

                            FarRight ->
                                "far right"

                            NearRight ->
                                "near right"
                    )
                |> Maybe.withDefault "far left"

        at name =
            [ A.attribute "style"
                ("--x: var(--" ++ name ++ String.fromInt i ++ "-x); --y: var(--" ++ name ++ String.fromInt i ++ "-y); --plate-y: var(--s" ++ String.fromInt i ++ "-y)")
            ]
    in
    Html.div [ A.class (corner ++ " " ++ Game.colorClass seat.color) ]
        [ Html.div (A.classList [ ( "plate", True ), ( "active", active ) ] :: at "s")
            [ Html.span [ A.class "name" ]
                [ text
                    (if room.you == Just i then
                        w "आप" "You"

                     else
                        Game.nameOf session.lang seat
                    )
                ]
            , Html.span
                [ A.class "progress"
                , A.attribute "aria-label"
                    (w
                        (String.fromInt room.each ++ " में से " ++ String.fromInt finished ++ " मोहरे घर पहुँचे")
                        (String.fromInt finished ++ " of " ++ String.fromInt room.each ++ " pawns home")
                    )
                ]
                (List.map (\n -> Html.i [ A.classList [ ( "in", n <= finished ) ] ] []) (List.range 1 room.each)
                    ++ [ Html.small [] [ text note ] ]
                )
            , if active && not seat.bot then
                viewTimer model room

              else
                text ""
            ]
        , Html.Keyed.node "div"
            (A.class "bubbles" :: at "b")
            (model.reactions
                |> List.filter (\r -> r.seat == i)
                |> List.map (\r -> ( String.fromInt r.id, Html.span [] [ text (emojiAt r.emoji) ] ))
            )
        , case model.bubble of
            Just bubble ->
                if bubble.seat == i then
                    Html.Keyed.node "div" (A.class "speech" :: at "b") [ ( String.fromInt bubble.id, Html.p [] [ text bubble.text ] ) ]

                else
                    text ""

            Nothing ->
                text ""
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


viewResult : Session -> Model -> Room -> Html Msg
viewResult session model room =
    let
        w =
            pick session.lang

        placed =
            room.seats |> List.indexedMap Tuple.pair |> List.sortBy (\( _, s ) -> s.place)

        won =
            room.you |> Maybe.andThen (\i -> seatAt i room) |> Maybe.map (.place >> (==) 1) |> Maybe.withDefault False

        winner =
            placed |> List.head |> Maybe.map (Tuple.second >> Game.nameOf session.lang) |> Maybe.withDefault ""
    in
    Html.div [ A.classList [ ( "overlay result", True ), ( "at-once", room.abandoned ) ] ]
        [ Html.section [ A.class "panel notice" ]
            [ Html.h2 []
                [ text
                    (if room.abandoned then
                        w "खेल अधूरा रहा" "Game abandoned"

                     else if won then
                        w "बधाई! आपकी जीत हुई!" "Congratulations! You won!"

                     else
                        w (winner ++ " की जीत हुई") (winner ++ " won")
                    )
                ]
            , if room.abandoned then
                Html.p [] [ text (w "सब लोग बीच में चले गए।" "Everyone left before it was finished.") ]

              else
                Html.ol [ A.class "standings" ]
                    (List.map
                        (\( i, seat ) ->
                            Html.li [ A.classList [ ( "me", room.you == Just i ) ] ]
                                [ Html.b [] [ text (Words.ordinal session.lang seat.place) ]
                                , Ui.portrait seat.face
                                , Html.span []
                                    [ text
                                        (if room.you == Just i then
                                            w "आप" "You"

                                         else
                                            Game.nameOf session.lang seat
                                        )
                                    ]
                                , Html.small [] [ text (captures session.lang seat.captures) ]
                                ]
                        )
                        placed
                    )
            , case model.reward of
                Just reward ->
                    viewReward session reward

                Nothing ->
                    text ""
            , case ( room.rematch, room.you ) of
                ( Just code, _ ) ->
                    Ui.linkButton { label = w "अगले खेल में जाएँ" "Join the next game", class = "primary", href = Route.toString (Route.Room code) }

                ( Nothing, Just _ ) ->
                    Ui.button
                        { label =
                            if model.rematching then
                                w "तैयारी हो रही है…" "Setting up…"

                            else
                                w "फिर से खेलें" "Play again"
                        , class = "primary"
                        , onPress =
                            if model.rematching then
                                Nothing

                            else
                                Just PressedRematch
                        }

                _ ->
                    text ""
            , Html.div [ A.class "row" ]
                [ Html.a [ A.class "text-button", A.href (Route.toString (Route.Replay room.code)) ] [ text (w "खेल दोबारा देखें" "Watch it again") ]
                , Html.a [ A.class "text-button", A.href (Route.toString Route.Home) ] [ text (w "शुरुआत पर जाएँ" "Back to start") ]
                ]
            ]
        ]


viewReward : Session -> Reward -> Html Msg
viewReward session reward =
    let
        w =
            pick session.lang
    in
    Html.div [ A.class "reward" ]
        [ Html.p [ A.class "gift" ]
            (List.repeat reward.lamps Ui.lamp
                ++ [ text
                        (if reward.lamps == 1 then
                            w "एक दीया मिला" "You earned a lamp"

                         else
                            w (String.fromInt reward.lamps ++ " दीये मिले") ("You earned " ++ String.fromInt reward.lamps ++ " lamps")
                        )
                   ]
            )
        , case reward.item of
            Just item ->
                Html.div [ A.class "unlocked" ]
                    [ Html.img [ A.src (Treasure.picture item), A.alt "" ] []
                    , Html.span []
                        [ Html.small [] [ text (w "नया मिला!" "New!") ]
                        , Html.strong [] [ text (Treasure.name session.lang item) ]
                        ]
                    , if Treasure.chosen session item then
                        Html.small [] [ text (w "✓ लग गया" "✓ In use") ]

                      else
                        Ui.button { label = w "लगाएँ" "Use it", class = "secondary", onPress = Just (PickedItem item) }
                    ]

            Nothing ->
                case Treasure.promise session of
                    Just promise ->
                        Html.p [ A.class "hint" ] [ text promise ]

                    Nothing ->
                        text ""
        ]


captures : Lang -> Int -> String
captures lang n =
    if n == 0 then
        ""

    else
        pick lang
            (String.fromInt n
                ++ (if n == 1 then
                        " मोहरा काटा"

                    else
                        " मोहरे काटे"
                   )
            )
            (String.fromInt n
                ++ (if n == 1 then
                        " capture"

                    else
                        " captures"
                   )
            )


{-| One plain sentence about what is going on.
-}
caption : Session -> Model -> Room -> String
caption session model room =
    let
        w =
            pick session.lang

        mine i =
            room.you == Just i

        name i =
            seatAt i room |> Maybe.map (Game.nameOf session.lang) |> Maybe.withDefault ""

        lost =
            List.filterMap
                (\event ->
                    case event of
                        LostTurn seat "three" ->
                            Just
                                (if mine seat then
                                    w "तीसरा 6 आया, बारी गई। " "A third 6. You lost the turn. "

                                 else
                                    w (name seat ++ " की तीन 6 पर बारी गई। ") (name seat ++ " lost the turn on a third 6. ")
                                )

                        LostTurn seat _ ->
                            Just
                                (if mine seat then
                                    w "आपकी कोई चाल नहीं थी। " "You had no move. "

                                 else
                                    w (name seat ++ " की कोई चाल नहीं। ") (name seat ++ " had no move. ")
                                )

                        _ ->
                            Nothing
                )
                room.events
                |> String.concat

        -- Why the same player goes again.
        again =
            room.events
                |> List.filterMap
                    (\event ->
                        case event of
                            Moved m ->
                                if m.seat /= room.turn then
                                    Nothing

                                else if not (List.isEmpty m.captured) then
                                    Just (w "मोहरा काटा! " "Captured! ")

                                else if m.to == Game.home then
                                    Just (w "घर पहुँचा! " "Home! ")

                                else
                                    Just (w "6 आया था। " "You rolled a 6. ")

                            _ ->
                                Nothing
                    )
                |> List.head

        caughtUp =
            (latest model |> Maybe.map .seq) == Just room.seq
    in
    if room.status /= Playing then
        ""

    else if mine room.turn then
        case room.phase of
            ToRoll ->
                case again of
                    Just why ->
                        why ++ w "फिर से फेंकिए!" "Roll again!"

                    Nothing ->
                        lost ++ w "आपकी बारी है" "Your turn"

            _ ->
                if caughtUp then
                    w (String.fromInt room.dice ++ " आया। चमकता मोहरा छुइए") ("You rolled " ++ String.fromInt room.dice ++ ". Touch a glowing pawn")

                else
                    w (String.fromInt room.dice ++ " आया") ("You rolled " ++ String.fromInt room.dice)

    else
        lost
            ++ (if room.phase == ToMove then
                    w (name room.turn ++ " का " ++ String.fromInt room.dice ++ " आया") (name room.turn ++ " rolled " ++ String.fromInt room.dice)

                else
                    w (name room.turn ++ " की बारी") (name room.turn ++ "'s turn")
               )


emojis : List ( String, ( String, String ) )
emojis =
    [ ( "👏", ( "ताली", "Applause" ) )
    , ( "😂", ( "हँसी", "Laugh" ) )
    , ( "😮", ( "हैरानी", "Surprise" ) )
    , ( "😢", ( "दुख", "Cry" ) )
    , ( "😡", ( "ग़ुस्सा", "Angry" ) )
    , ( "🔥", ( "कमाल", "Fire" ) )
    , ( "🍀", ( "शुभकामना", "Good luck" ) )
    , ( "👋", ( "नमस्ते", "Hello" ) )
    ]


{-| Sent as numbers after the emoji. The server allows six; see REACTION\_COUNT in worker/room.ts.
-}
phrases : List ( String, String )
phrases =
    [ ( "वाह! क्या बात है!", "Wow, well played!" )
    , ( "अरे बाप रे!", "Oh my!" )
    , ( "जल्दी चलिए!", "Hurry up!" )
    , ( "बच गए!", "That was close!" )
    , ( "अब मेरी बारी देखो!", "Now watch me!" )
    , ( "पहले चाय पी लीजिए!", "Have some tea first!" )
    ]


emojiAt : Int -> String
emojiAt i =
    emojis |> List.drop i |> List.head |> Maybe.map Tuple.first |> Maybe.withDefault ""


phraseAt : Lang -> Int -> String
phraseAt lang i =
    phrases |> List.drop i |> List.head |> Maybe.map (\( hindi, english ) -> pick lang hindi english) |> Maybe.withDefault ""
